#!/usr/bin/env node
// Full, uncropped screens of the running app in a portrait window, for the social video.
// Writes out/screens/s*.png and out/screens/index.json [{ file, kicker, title }]; anim.html finds them by kicker.
//   node screens.mjs [app url]
import fs from 'fs';
import path from 'path';
import { openApp, openStudy, bringTop, outDir, showConversation, conversationAt } from './app.mjs';

const OUT = outDir('screens');
const { browser, page, settle } = await openApp(process.argv[2], { scale: 2 });
const list = [];
const shot = async (kicker, title) => { const file = `s${list.length + 1}.png`; await page.screenshot({ path: path.join(OUT, file) }); list.push({ file, kicker, title }); console.log('shot', file, title); };

try {
  await settle(500);
  await shot('Studies', 'Every study, on one map');

  // the whole method hypergraph on the Methods page
  await page.getByRole('button', { name: 'Methods', exact: true }).first().click(); await settle(3500);
  await shot('Method hypergraph', 'Capabilities as hyperedges between typed data');
  await page.getByRole('button', { name: 'Studies', exact: true }).first().click(); await settle(2500);

  await page.getByText('Gulf-codex-sol', { exact: true }).first().click(); await settle(2500);
  await page.getByRole('button', { name: 'Hide the agent' }).first().click().catch(() => console.log('no agent toggle')); await settle(1000);
  await shot('Study', 'Four questions, planned and run');

  await page.getByRole('button', { name: /Analysis\s*Methods and tools/i }).first().click(); await settle(2500);
  await bringTop(page.getByText(/How this plan connects/i), 90); await settle(800);
  await shot('Analysis', 'The plan, resolved on the method graph');

  await page.getByRole('button', { name: 'Methods', exact: true }).first().click(); await settle(2500);
  await page.getByPlaceholder(/Search capabilities/).fill('skew surge'); await settle(1000);
  await page.getByText(/Skew surge per tidal cycle/).first().click(); await settle(2500);
  await shot('Method graph', 'Each capability, its methods and its data');

  await page.getByRole('button', { name: 'Runnable methods', exact: true }).first().click(); await settle(2000);
  await page.getByPlaceholder(/Search/).first().fill('return levels'); await settle(1000);
  await page.getByText(/Return levels from block maxima/i).first().click(); await settle(2000);
  await shot('Runnable methods', 'Methods tested against published results');

  await page.getByRole('button', { name: 'Agent procedures', exact: true }).first().click(); await settle(2000);
  await page.getByPlaceholder(/Search procedures/).fill('return levels'); await settle(1000);
  await page.getByText(/Return levels from block maxima/i).first().click(); await settle(2000);
  await bringTop(page.getByText(/^Use when/), 330); await settle(800);
  await shot('Agent procedures', 'What the agent reads before it plans');

  // the agent's conversation on the flood study (Codex), docked beside the study: the request, then the plan it reports
  await page.getByRole('button', { name: 'Studies', exact: true }).first().click(); await settle(2500);
  await openStudy(page, settle, 'Flood-beaverdam-codex', 'roughness');
  await showConversation(page, settle);
  await conversationAt(page, 'This study simulates the flood of 16 May', 48);
  await shot('Agent', 'One request to the agent');
  await conversationAt(page, 'Scope confirmed and question', 48);
  await shot('Agent plan', 'The agent reports the plan, ready to run');
} catch (e) {
  console.error('failed:', e.message.split('\n')[0]);
  await page.screenshot({ path: path.join(OUT, 'failed.png') });
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(list, null, 1));
await browser.close();
