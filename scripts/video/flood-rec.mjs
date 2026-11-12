#!/usr/bin/env node
// Records the FluxCell flood animations as the app shows them: the Results page of the Beaver Dam study,
// where the agent's run (hydro-flood-simulation + hydro-animate-raster) left them. Nothing is re-run.
// Writes out/floodrec/*.jpg and index.json { study, frames:[{f,ts}], start, end }.
//   node flood-rec.mjs [app url] [study name]
import fs from 'fs';
import path from 'path';
import { openApp, outDir, sleep } from './app.mjs';

const OUT = outDir('floodrec');
const { browser, page, settle } = await openApp(process.argv[2]);
try {
  const names = (await page.getByText(/beaverdam/i).allInnerTexts()).map((s) => s.trim());
  const pick = process.argv[3] || names.find((n) => /^flood-beaverdam-codex$/i.test(n)) || names[0];
  // the study row (its description names the roughness cases), not the map label
  const row = page.getByRole('row').filter({ hasText: pick }).filter({ hasText: 'roughness' }).first().getByText(pick, { exact: true });
  await page.mouse.move(300, 950);
  for (let i = 0; i < 40; i++) { const b = await row.boundingBox(); if (b && b.y > 700 && b.y < 1080) break; await page.mouse.wheel(0, b && b.y < 700 ? -150 : 150); await sleep(120); }
  const rb = await row.boundingBox();
  await page.mouse.click(rb.x + 10, rb.y + rb.height / 2); await settle(2500);
  await page.getByRole('button', { name: 'Hide the agent' }).first().click().catch(() => {}); await settle(800);
  await page.getByRole('button', { name: /Results\s*Numbers/i }).first().click(); await settle(3000);
  const gif = page.locator('img[src*="flood_animation"]').first();
  if (!(await gif.count())) throw new Error(`no flood animation on the Results page of ${pick}`);
  await gif.evaluate((el) => { let p = el.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement; const r = el.getBoundingClientRect(); (p || document.scrollingElement).scrollBy(0, r.top - 330); });
  await settle(800);
  // reload the image so the animation plays from its first frame
  await gif.evaluate((el) => { const s = el.src; el.src = ''; el.src = s; }); await sleep(300);
  const frames = []; let n = 0;
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const f = `${String(n++).padStart(4, '0')}.jpg`; fs.writeFileSync(path.join(OUT, f), Buffer.from(data, 'base64'));
    frames.push({ f, ts: metadata.timestamp }); await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const start = Date.now() / 1000;
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  await sleep(9500);
  await cdp.send('Page.stopScreencast');
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ study: pick, frames, start, end: Date.now() / 1000 }));
  console.log('frames', frames.length, 'study', pick);
} catch (e) { console.error('failed:', e.message.split('\n')[0]); await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
await browser.close();
