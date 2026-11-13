// Runs FluxCell's fused MUSCL-Hancock/HLLC WebGPU kernel (fluxcell/webgpu.mjs + shaders) on the GPU.
// Node has no WebGPU of its own, so the solver runs in a headless Chromium-family browser
// (Playwright, already a HydroClaw dependency) on a localhost page, the secure context WebGPU needs.
// Same contract as solve.mjs: reads <dir>/config.json and <dir>/bed.f32, writes frames.f32,
// max_depth.f32, arrival_s.f32 and run.json. Exits with code 3 when no WebGPU adapter is available.
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FC = path.join(ROOT, 'fluxcell');
const dir = path.resolve(process.argv[2]);
// Playwright is a devDependency of HydroClaw; without it the skill falls back to the CPU solver (exit code 3).
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'node_modules', 'playwright', 'index.mjs')).href)
  .catch(() => { process.stderr.write('Playwright is not installed (npm install in the HydroClaw folder)\n'); process.exit(3); });

const PAGE = `<!doctype html><meta charset="utf-8"><title>fluxcell</title><script type="module">
import { compileKernels, createSolver } from '/fc/webgpu.mjs';
const post = (name, body) => fetch('/out/' + name, { method: 'POST', body });
const log = (m) => post('log', m);
window.__run = async () => {
  const adapter = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return { noGpu: true };
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage,
    maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
  const c = await (await fetch('/work/config.json')).json();
  const bed = new Float32Array(await (await fetch('/work/bed.f32')).arrayBuffer());
  const n = c.width * c.height, area = c.dx * c.dy, solid = Uint8Array.from(c.solid);
  const kernels = await compileKernels(device, c.scheme === 'rusanov' ? 'rusanov' : 'muscl-fused');
  const solver = await createSolver(device,
    { width: c.width, height: c.height, dx: c.dx, dy: c.dy, rain: c.rain_m_s || 0, boundaryX: c.boundary, boundaryY: c.boundary },
    { state: new Float32Array(4 * n), bed: bed.map((z, i) => (solid[i] ? 0 : z)), manning: new Float32Array(n).fill(c.manning), solid }, kernels);
  const interp = (s, t) => { if (t <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) if (t <= s[i][0]) { const [t0, q0] = s[i - 1], [t1, q1] = s[i]; return q0 + (q1 - q0) * (t - t0) / (t1 - t0); }
    return s[s.length - 1][1]; };
  const sources = c.sources || [];
  const rainSeries = c.rain_series || null;
  const rainAt = (t) => (rainSeries ? interp(rainSeries, t) : 0);
  let lastRain = null;
  let openCells = null;
  const forcing = (t0, t1, cellArea, solidMask, n) => {
    const r = rainSeries ? 0.5 * (rainAt(t0) + rainAt(t1)) : 0;
    const inflowRate = new Map();
    for (const s of sources) {
      const q = 0.5 * (interp(s.series, t0) + interp(s.series, t1));
      for (const k of s.cells) inflowRate.set(k, (inflowRate.get(k) || 0) + q / (s.cells.length * cellArea));
    }
    if (rainSeries && r !== lastRain) {
      if (!openCells) { const o = []; for (let i = 0; i < n; i++) if (!solidMask[i]) o.push(i); openCells = Int32Array.from(o); }
      const rates = new Float32Array(openCells.length).fill(r);
      for (let j = 0; j < openCells.length; j++) { const add = inflowRate.get(openCells[j]); if (add) rates[j] += add; }
      lastRain = r;
      return [openCells, rates, r];
    }
    if (!inflowRate.size) return null;
    const idx = [...inflowRate.keys()];
    return [idx, idx.map((k) => r + inflowRate.get(k)), r];
  };
  
  const maxDepth = new Float32Array(n), arrival = new Float32Array(n).fill(NaN), frames = [], started = performance.now();
  const maxSpeed = new Float32Array(n), maxDV = new Float32Array(n);   // per-cell maxima for flood hazard
  let steps = 0, state = await solver.readState();
  const sample = () => { for (let i = 0; i < n; i++) { const h = state[4 * i]; if (h > maxDepth[i]) maxDepth[i] = h;
    if (h > c.depth_threshold_m) { if (Number.isNaN(arrival[i])) arrival[i] = solver.time;
      const v = Math.hypot(state[4 * i + 1], state[4 * i + 2]) / h; if (v > maxSpeed[i]) maxSpeed[i] = v; if (h * v > maxDV[i]) maxDV[i] = h * v; } } };
  const frame = async () => {
    const d = new Float32Array(n); let vol = 0, wet = 0, vmax = 0;
    for (let i = 0; i < n; i++) { const h = state[4 * i]; d[i] = h; vol += h * area;
      if (h > c.depth_threshold_m) { wet++; vmax = Math.max(vmax, Math.hypot(state[4 * i + 1], state[4 * i + 2]) / h); } }
    await post('frame', d);
    frames.push({ time_s: solver.time, volume_m3: vol, flooded_area_km2: wet * area / 1e6, max_depth_m: d.reduce((a, b) => Math.max(a, b), 0),
      max_speed_m_s: vmax, source_volume_m3: solver.sourceVolume, boundary_outflow_m3: await solver.readBoundaryOutflow(), steps });
  };
  try {
    await frame();
    // integer frame and update counters: the GPU clock is f32-accurate, so targets are never compared to 1e-6 s
    const nFrames = Math.ceil(c.duration_s / c.frame_s - 1e-9), perFrame = Math.max(1, Math.round(c.frame_s / c.update_s));
    for (let k = 1; k <= nFrames; k++) {
      const nextFrame = Math.min(c.duration_s, k * c.frame_s);
      for (let u = 1; u <= perFrame && solver.time < nextFrame - 1e-3; u++) {
        const t1 = Math.min(nextFrame, (k - 1) * c.frame_s + u * (c.frame_s / perFrame));
        if (sources.length || rainSeries) {
          const f = forcing(solver.time, t1, area, solid, n);
          if (f) solver.setSources(f[0], f[1]);
        }
        if (t1 - solver.time < 1e-3) continue;
        const r = await solver.advance(t1 - solver.time, { batch: 256 }); steps += r.steps;
        state = await solver.readState(); sample();   // max depth and arrival sampled every update interval
        if (steps > c.max_steps) throw new Error('stopped after ' + steps + ' steps; coarsen the grid or shorten the run');
      }
      await frame(); log('t = ' + (solver.time / 3600).toFixed(2) + ' h, ' + steps + ' steps');
    }
    await post('max_depth.f32', maxDepth); await post('arrival_s.f32', arrival);
    await post('max_speed.f32', maxSpeed); await post('max_dv.f32', maxDV);
    const last = frames[frames.length - 1];
    return { frames, steps, wall_seconds: (performance.now() - started) / 1000, scheme: c.scheme === 'rusanov' ? 'rusanov (GPU)' : 'muscl-fused (GPU)',
      counters: solver.counters, sample_interval_s: c.update_s, mass_error_m3: last.volume_m3 - (last.source_volume_m3 - last.boundary_outflow_m3) };
  } finally { solver.destroy(); device.destroy(); }
};
</script>`;

const types = { '.mjs': 'text/javascript', '.wgsl': 'text/plain', '.json': 'application/json' };
const framesFd = fs.openSync(path.join(dir, 'frames.f32'), 'w');
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'content-type': type }); res.end(body); };
  if (req.method === 'POST' && url.startsWith('/out/')) {
    const chunks = []; req.on('data', (d) => chunks.push(d)); req.on('end', () => {
      const body = Buffer.concat(chunks), name = path.basename(url);
      if (name === 'frame') fs.writeSync(framesFd, body);
      else if (name === 'log') process.stderr.write(`${body}\n`);
      else if (/^(max_depth|arrival_s|max_speed|max_dv)\.f32$/.test(name)) fs.writeFileSync(path.join(dir, name), body);
      send(204, '');
    });
    return;
  }
  if (url === '/') return send(200, PAGE, 'text/html');
  const file = url.startsWith('/fc/') ? path.join(FC, url.slice(4)) : url.startsWith('/work/') ? path.join(dir, path.basename(url)) : null;
  if (!file || !file.startsWith(url.startsWith('/fc/') ? FC : dir) || !fs.existsSync(file)) return send(404, 'not found');
  send(200, fs.readFileSync(file), types[path.extname(file)] || 'application/octet-stream');
}).listen(0, '127.0.0.1');
await new Promise((r) => server.on('listening', r));

let browser, code = 0;
try {
  const args = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
  for (const channel of [process.env.FLUXCELL_BROWSER, 'msedge', 'chrome', undefined].filter((c, i, a) => a.indexOf(c) === i)) {
    try { browser = await chromium.launch({ channel, headless: true, args }); break; } catch { /* try the next browser */ }
  }
  if (!browser) throw Object.assign(new Error('no Chromium-family browser for WebGPU (install Edge or Chrome, or run npx playwright install chromium)'), { noGpu: true });
  const page = await browser.newPage();
  page.on('pageerror', (e) => process.stderr.write(`page error: ${e.message}\n`));
  await page.goto(`http://localhost:${server.address().port}/`);
  const run = await page.evaluate(() => window.__run());
  if (run.noGpu) throw Object.assign(new Error('the browser exposes no WebGPU adapter'), { noGpu: true });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run));
} catch (e) {
  process.stderr.write(`${e.message}\n`); code = e.noGpu ? 3 : 1;
} finally {
  fs.closeSync(framesFd); await browser?.close(); server.close();
}
process.exit(code);
