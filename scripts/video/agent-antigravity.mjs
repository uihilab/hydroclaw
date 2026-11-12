// Antigravity (Gemini) on the Gulf study: the request and the plan it reports, clipped to the conversation
import path from 'path';
import { openApp, openStudy, outDir, showConversation, conversationAt, conversationBox } from './app.mjs';
const OUT = outDir('readme');
const { browser, page, settle } = await openApp(process.argv[2], { scale: 2, view: { width: 1600, height: 1000 } });
try {
  await openStudy(page, settle, 'Gulf-antigravity-v3');
  await showConversation(page, settle);
  const clip = await conversationBox(page);
  await conversationAt(page, 'This study is about compound flooding', 16);
  await page.screenshot({ path: path.join(OUT, 'agent-antigravity-request.png'), clip });
  await conversationAt(page, 'The study scope and the three estuary questions', 16);
  await page.screenshot({ path: path.join(OUT, 'agent-antigravity-plan.png'), clip });
  await conversationAt(page, 'Plan Steps (14 steps', 16);
  await page.screenshot({ path: path.join(OUT, 'agent-antigravity-steps.png'), clip });
  console.log('ok', clip);
} catch (e) { console.error('failed:', e.message.split(String.fromCharCode(10))[0]); await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
await browser.close();
