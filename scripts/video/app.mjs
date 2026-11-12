// Shared by the capture scripts: opens the running app (npm run dev) in headless Edge, portrait,
// with the study's token-budget line hidden, and waits for the studies list.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIEW = { width: 1080, height: 1180 };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const outDir = (name) => { const d = path.join(HERE, 'out', name); fs.mkdirSync(d, { recursive: true }); return d; };

export async function openApp(url = 'http://localhost:5200/', { scale = 1, view = VIEW } = {}) {
  const browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage({ viewport: view, deviceScaleFactor: scale });
  await page.addInitScript(() => setInterval(() => {
    for (const el of document.querySelectorAll('div, p, span')) {
      if (!el.textContent.trim().startsWith('Agent tokens used')) continue;
      let top = el; while (top.parentElement && top.parentElement.textContent.trim().startsWith('Agent tokens used')) top = top.parentElement;
      top.style.display = 'none';
    }
  }, 50));
  const settle = async (ms = 1500) => { await page.waitForLoadState('networkidle').catch(() => {}); await sleep(ms); };
  await page.goto(url);
  await page.getByText(/Galveston Bay, Pensacola Bay/).first().waitFor({ timeout: 30000 });
  await settle(1500);
  return { browser, page, settle };
}

// scroll the element's scroll container so the element sits `offset` px below the top of the window
export const bringTop = (loc, offset = 120) => loc.first().evaluate((el, off) => {
  let p = el.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
  const r = el.getBoundingClientRect(); (p || document.scrollingElement).scrollBy(0, r.top - off);
}, offset);

// open a study from the studies list by its name (the table row, not the map label)
export async function openStudy(page, settle, name, rowText) {
  let row = page.getByRole('row').filter({ hasText: name });
  if (rowText) row = row.filter({ hasText: rowText });
  const cell = row.first().getByText(name, { exact: true });
  await page.mouse.move(300, 700);
  const H = page.viewportSize().height;
  for (let i = 0; i < 40; i++) { const b = await cell.boundingBox(); if (b && b.y > H * 0.3 && b.y < H * 0.9) break; await page.mouse.wheel(0, b && b.y < H * 0.3 ? -150 : 150); await new Promise((r) => setTimeout(r, 120)); }
  const b = await cell.boundingBox(); await page.mouse.click(b.x + 10, b.y + b.height / 2); await settle(2500);
}

// the agent panel's message list: the largest scrollable box on the right of the window
const agentList = (page, fn, arg) => page.evaluate(([fn, arg]) => {
  const vw = innerWidth;
  const els = [...document.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && r.left > vw * 0.4 && r.right > vw - 80; });
  els.sort((x, y) => y.scrollHeight - x.scrollHeight);
  return new Function('p', 'arg', fn)(els[0], arg);
}, [fn, arg]);
// open the agent beside the study and load its whole conversation (earlier messages load on scrolling up)
export async function showConversation(page, settle) {
  await page.locator('button[title="Show the agent"]:visible').first().click({ timeout: 3000 }).catch(() => {}); await settle(2500);
  const vp = page.viewportSize(); await page.mouse.move(vp.width - 200, vp.height * 0.4);
  for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, -1500); await sleep(400); }
}
// scroll the conversation so the message containing `text` sits `offset` px below the top of the list
export async function conversationAt(page, text, offset = 16) {
  await agentList(page, `const m = [...p.querySelectorAll('*')].filter((e) => e.textContent.includes(arg.text)).sort((x, y) => x.textContent.length - y.textContent.length)[0];
    p.scrollTop = 0; if (m) p.scrollTop = m.getBoundingClientRect().top - p.getBoundingClientRect().top - arg.offset; return 0;`, { text, offset });
  await sleep(700);
}
export const conversationBox = (page) => agentList(page, 'const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height };');
