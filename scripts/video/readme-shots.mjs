#!/usr/bin/env node
// README images from the running app: the "How this plan connects" panel of the Beaver Dam study,
// and three full screens: the studies page, the agent's conversation on that study, the method hypergraph.
// Writes out/readme/*.png (plan-flood, studies, agent, hypergraph); copy them to docs/images.
//   node readme-shots.mjs [app url]
import path from 'path';
import { openApp, openStudy, bringTop, outDir, showConversation, conversationAt, conversationBox } from './app.mjs';
import { sleep } from './app.mjs';

const OUT = outDir('readme');
const { browser, page, settle } = await openApp(process.argv[2], { scale: 2, view: { width: 1280, height: 1100 } });
try {
  await openStudy(page, settle, 'Flood-beaverdam-codex', 'roughness');
  await page.getByRole('button', { name: 'Hide the agent' }).first().click({ timeout: 3000 }).catch(() => {}); await settle(800);
  await page.getByRole('button', { name: /Analysis\s*Methods and tools/i }).first().click(); await settle(2500);
  const head = page.getByText(/^How this plan connects$/i).first();
  await bringTop(head, 200); await settle(800);
  const hb = await head.boundingBox();
  const legend = page.getByText('Missing', { exact: true }).first(), lb = await legend.boundingBox();
  const x = Math.max(0, hb.x - 8), y = hb.y - 10;
  await page.screenshot({ path: path.join(OUT, 'plan-flood.png'), clip: { x, y, width: 1280 - x - 24, height: lb.y + lb.height + 12 - y } });
  console.log('plan-flood.png');
} catch (e) { console.error('failed:', e.message.split('\n')[0]); await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
await browser.close();

// full screens, landscape
{
  const { browser, page, settle } = await openApp(process.argv[2], { scale: 2, view: { width: 1600, height: 1000 } });
  const shot = async (n) => { await page.screenshot({ path: path.join(OUT, `${n}.png`) }); console.log(`${n}.png`); };
  try {
    await settle(800);
    await shot('studies');
    await page.getByRole('button', { name: 'Methods', exact: true }).first().click(); await settle(3500);
    await shot('hypergraph');
    await page.getByRole('button', { name: 'Studies', exact: true }).first().click(); await settle(2500);
    await openStudy(page, settle, 'Flood-beaverdam-codex', 'roughness');
    await showConversation(page, settle);
    // three moments of the conversation: the request, the plan it reports, a failed step sent back and fixed
    for (const [n, text] of [['agent-request', 'This study simulates the flood of 16 May'], ['agent-plan', 'Scope confirmed and question'], ['agent-fix', 'Some steps failed when the plan ran']]) {
      await conversationAt(page, text, 48);
      const b = await conversationBox(page);
      await page.screenshot({ path: path.join(OUT, `${n}.png`), clip: { x: b.x, y: b.y - 44, width: b.width, height: b.height + 44 } });
      console.log(`${n}.png`);
    }
  } catch (e) { console.error('failed:', e.message.split(String.fromCharCode(10))[0]); await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
  await browser.close();
}
