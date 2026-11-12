#!/usr/bin/env node
// Renders anim.html frame by frame with headless Edge and pipes the frames to ffmpeg.
//   node render.mjs github|social [--stills 0,5,12] [--fps 30] [--out file.mp4]
//   node render.mjs gif --study gulf|flood [--fps 15] [--out file.gif]   (README loop, nodes only)
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const comp = process.argv[2] || 'github';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const gif = comp === 'gif', study = arg('--study', 'gulf');
const fps = Number(arg('--fps', gif ? 15 : 30));
const stills = arg('--stills', null);
const out = arg('--out', path.join(HERE, 'out', gif ? `hypergraph-${study}.gif` : `hydroclaw-${comp}.mp4`));
const size = { social: { width: 1080, height: 1350 }, gif: { width: 1200, height: 675 } }[comp] || { width: 1920, height: 1080 };

const TYPES = { '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const p = path.join(HERE, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(HERE) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()); });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://localhost:${port}/anim.html?comp=${comp}&study=${study}`);
await page.waitForFunction(() => window.READY === true, null, { timeout: 60000 });
const duration = await page.evaluate(() => window.DURATION);

// GIF frames go as PNG so the palette sees clean colours
const grab = async (t, png = gif) => {
  const b64 = await page.evaluate(async ([t, png]) => { await window.renderFrame(t); return document.getElementById('c').toDataURL(png ? 'image/png' : 'image/jpeg', 0.95).split(',')[1]; }, [t, png]);
  return Buffer.from(b64, 'base64');
};

if (stills) {
  const dir = path.join(HERE, 'out', arg('--dir', 'stills')); fs.mkdirSync(dir, { recursive: true });
  for (const s of stills.split(',').map(Number)) fs.writeFileSync(path.join(dir, `${gif ? study : comp}_${String(s).replace('.', '_')}.jpg`), await grab(s, false));
  console.log(`stills written to ${dir}`);
} else {
  const enc = gif
    ? ['-filter_complex', 'split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0']
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', gif ? 'png' : 'mjpeg', '-i', '-', ...enc, out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round(duration * fps);
  for (let f = 0; f < n; f++) {
    const buf = await grab(f / fps);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 150 === 0) process.stdout.write(`${f}/${n} `);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log(`\n${out}`);
}
await browser.close();
server.close();
