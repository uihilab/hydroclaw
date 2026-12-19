/**
 * Context compression for HydroClaw's agents through Headroom (github.com/headroomlabs-ai/headroom,
 * Apache-2.0). Headroom's proxy sits between an agent and its model API and compresses what the agent
 * sends: tool results (HydroClaw's MCP tables, run records, logs), code and prose, keeping the
 * originals retrievable. HydroClaw runs the proxy on this machine and points the agents it launches at
 * it: Claude through ANTHROPIC_BASE_URL, Codex through openai_base_url, Antigravity CLI through
 * GOOGLE_GEMINI_BASE_URL with a Gemini API key (not with a Google sign-in; see agyHeadroomEnv), Gemini CLI through
 * CODE_ASSIST_ENDPOINT or GOOGLE_GEMINI_BASE_URL, and the OpenAI-compatible providers through the
 * proxy's x-headroom-base-url header. HydroClaw's MCP server also compresses its own tool results
 * through the proxy (core/src/compress.ts), which covers the tool outputs the Gemini route leaves as
 * they are.
 *
 * Headroom installs into its own environment (compute/.headroom, `npm run setup:headroom`), apart
 * from the methods' compute/.venv. Its anonymous telemetry beacon is turned off. The choice lives in
 * ~/.hydroclaw/headroom.json ({ enabled, port }); it is on by default once Headroom is installed.
 * When the proxy is off, missing or does not start, agents connect directly: compression never
 * stops an agent from running.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SETTINGS_FILE = path.join(os.homedir(), '.hydroclaw', 'headroom.json');
const LOG_FILE = path.join(os.homedir(), '.hydroclaw', 'logs', 'headroom.log');
const DEFAULT_PORT = 8787;
const START_TIMEOUT_MS = 90000;

// OpenAI-compatible endpoints the proxy may forward to (server/openai-compatible.js). The proxy takes a
// client-chosen upstream only from this list, and HydroClaw routes only these through it: any other base
// URL connects directly, so a request can never fall back to another provider's API with this key.
export const OPENAI_COMPAT_UPSTREAMS = [
  'http://localhost:11434', 'http://127.0.0.1:11434', // Ollama
  'http://localhost:1234', 'http://127.0.0.1:1234',   // LM Studio
  'https://api.groq.com', 'https://api.together.xyz', 'https://api.mistral.ai', 'https://api.fireworks.ai',
];

let child = null;
let starting = null;
let lastError = null;

export function headroomBinary() {
  if (process.env.HEADROOM_BIN && fs.existsSync(process.env.HEADROOM_BIN)) return process.env.HEADROOM_BIN;
  const venv = path.join(ROOT, 'compute', '.headroom');
  const bin = process.platform === 'win32' ? path.join(venv, 'Scripts', 'headroom.exe') : path.join(venv, 'bin', 'headroom');
  return fs.existsSync(bin) ? bin : null;
}

export function readHeadroomSettings() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { /* defaults */ }
  return { enabled: s.enabled !== false, port: Number.isInteger(s.port) && s.port > 0 ? s.port : DEFAULT_PORT };
}

export function writeHeadroomSettings(patch = {}) {
  const next = { ...readHeadroomSettings() };
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (patch.port != null) {
    const p = Number(patch.port);
    if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('port must be a number between 1024 and 65535');
    next.port = p;
  }
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  if (!next.enabled) stopHeadroom();
  return next;
}

const baseUrl = (port) => `http://127.0.0.1:${port}`;

/**
 * The name Headroom files a study's savings under: its folder name. Launchers put it in the proxy URL
 * (/p/<name>, which the proxy strips), the MCP server sends it as x-headroom-project (core/src/compress.ts).
 */
export function headroomProject(projectPath) {
  if (!projectPath) return null;
  const name = path.basename(path.resolve(String(projectPath))).trim();
  return name ? name.slice(0, 128) : null;
}

const forProject = (url, projectPath) => {
  const name = headroomProject(projectPath);
  return name ? `${url}/p/${encodeURIComponent(name)}` : url;
};

async function healthy(port) {
  try {
    const r = await fetch(`${baseUrl(port)}/health`, { signal: AbortSignal.timeout(2000) });
    const d = await r.json();
    return d?.service === 'headroom-proxy' && d?.ready !== false;
  } catch {
    return false;
  }
}

function start(port, bin) {
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  const log = fs.openSync(LOG_FILE, 'a');
  child = spawn(bin, ['proxy', '--port', String(port)], {
    env: { ...process.env, HEADROOM_BEACON: 'off', HEADROOM_ALLOWED_BASE_URLS: OPENAI_COMPAT_UPSTREAMS.join(',') },
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  child.on('exit', (code) => {
    if (code && code !== 0) lastError = `the proxy exited with code ${code} (see ${LOG_FILE})`;
    child = null;
  });
  child.on('error', (e) => { lastError = e.message; child = null; });
}

/**
 * The proxy's base URL, starting it when needed; null when compression is off, not installed or
 * not running within `waitMs` (the agent then connects directly).
 */
export async function headroomUrl({ waitMs = START_TIMEOUT_MS } = {}) {
  const { enabled, port } = readHeadroomSettings();
  const bin = headroomBinary();
  if (!enabled || !bin) return null;
  if (await healthy(port)) return baseUrl(port);
  if (!starting) {
    starting = (async () => {
      lastError = null;
      if (!child) start(port, bin);
      const until = Date.now() + START_TIMEOUT_MS;
      while (Date.now() < until && child) {
        if (await healthy(port)) return true;
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (!lastError) lastError = child ? `the proxy did not become ready within ${START_TIMEOUT_MS / 1000} s` : 'the proxy stopped while starting';
      return false;
    })().finally(() => { starting = null; });
  }
  const ok = await Promise.race([starting, new Promise((r) => setTimeout(() => r(false), waitMs))]);
  if (!ok) {
    console.warn(`[headroom] agents connect directly: ${lastError || 'the proxy is still starting'}`);
    return null;
  }
  return baseUrl(port);
}

/** Start the proxy in the background when the server starts, so the first agent message does not wait. */
export function warmHeadroom() {
  headroomUrl().catch(() => {});
}

export function stopHeadroom() {
  if (!child) return;
  const pid = child.pid;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  else child.kill();
  child = null;
}
process.on('exit', stopHeadroom);

/** Environment for the Claude Agent SDK: the proxy, and tool deferral kept on behind a custom host. */
export async function claudeHeadroomEnv(baseEnv = process.env, projectPath = null) {
  const url = await headroomUrl({ waitMs: 20000 });
  if (!url) return null;
  return { ...baseEnv, ANTHROPIC_BASE_URL: forProject(url, projectPath), ENABLE_TOOL_SEARCH: baseEnv.ENABLE_TOOL_SEARCH || 'true' };
}

/**
 * Environment for Antigravity CLI (agy): a Gemini API key's requests (GOOGLE_GEMINI_BASE_URL) go through the
 * proxy. A Google sign-in's requests do not: Headroom (0.44–0.45) forwards every Antigravity Cloud Code request
 * to daily-cloudcode-pa.sandbox.googleapis.com, whose model catalog differs from the production endpoint agy
 * signs in to, so through the proxy agy rejects its own models or gets 404 (tested 2026-12-02). Headroom has no
 * setting for that upstream, and it does not compress Gemini tool outputs anyway; HydroClaw's own tool results
 * are still compressed for Antigravity in the MCP server (core/src/compress.ts). An endpoint the user set
 * themselves is kept.
 */
export async function agyHeadroomEnv(baseEnv = process.env, projectPath = null) {
  const proxy = await headroomUrl({ waitMs: 20000 });
  if (!proxy) return {};
  return baseEnv.GOOGLE_GEMINI_BASE_URL ? {} : { GOOGLE_GEMINI_BASE_URL: forProject(proxy, projectPath) };
}

/**
 * Environment for Gemini CLI: a Google sign-in goes to Code Assist (CODE_ASSIST_ENDPOINT), a Gemini API
 * key to the Gemini API (GOOGLE_GEMINI_BASE_URL). An endpoint the user set themselves is kept.
 */
export async function geminiCliHeadroomEnv(baseEnv = process.env, projectPath = null) {
  const proxy = await headroomUrl({ waitMs: 20000 });
  if (!proxy) return {};
  const url = forProject(proxy, projectPath);
  return {
    ...(baseEnv.CODE_ASSIST_ENDPOINT ? {} : { CODE_ASSIST_ENDPOINT: url }),
    ...(baseEnv.GOOGLE_GEMINI_BASE_URL ? {} : { GOOGLE_GEMINI_BASE_URL: url }),
  };
}

/**
 * Client options for an OpenAI-compatible provider: the proxy as base URL, with the provider's own URL in
 * x-headroom-base-url. Null (connect directly) when compression is off or the URL is not one the proxy
 * accepts.
 */
export async function openaiCompatHeadroom(providerBaseUrl, projectPath = null) {
  // The proxy appends /v1/chat/completions to the upstream it is given, so it gets the base without /v1.
  const base = String(providerBaseUrl || '').replace(/\/+$/, '');
  if (!base.endsWith('/v1')) return null;
  let origin;
  try { origin = new URL(base).origin; } catch { return null; }
  if (!OPENAI_COMPAT_UPSTREAMS.includes(origin)) return null;
  const url = await headroomUrl({ waitMs: 20000 });
  if (!url) return null;
  return { baseURL: `${forProject(url, projectPath)}/v1`, defaultHeaders: { 'x-headroom-base-url': base.slice(0, -3) } };
}

/** Codex config override routing its model requests through the proxy. */
export async function codexHeadroomConfig(projectPath = null) {
  const url = await headroomUrl({ waitMs: 20000 });
  return url ? { openai_base_url: `${forProject(url, projectPath)}/v1` } : {};
}

/** Headroom's lifetime savings store: { lifetime, projects: { <name>: { requests, tokens_saved, total_input_tokens } } }. */
async function lifetimeSavings(port) {
  try {
    const r = await fetch(`${baseUrl(port)}/stats`, { signal: AbortSignal.timeout(5000) });
    return (await r.json())?.persistent_savings || null;
  } catch {
    return null;
  }
}

// Per-study record of what Headroom saved, in <study>/.hydroclaw/compression.jsonl. Headroom keeps per-project
// totals in memory and writes them to disk only every 25 requests or on a clean shutdown, so HydroClaw
// records them itself: after each agent turn (usage.js recordUsage) it appends what the proxy saved for the
// study since the previous record. Each line keeps the proxy's running totals (mark) and process id, so the
// next record counts only what is new, and a restarted proxy starts again from zero.
const SAVINGS_LOG = 'compression.jsonl';
const recordChains = new Map();

async function projectSnapshot(port, name) {
  try {
    const [health, store] = await Promise.all([
      fetch(`${baseUrl(port)}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()),
      lifetimeSavings(port),
    ]);
    const p = store?.projects?.[name] || {};
    const pid = health?.config?.pid;
    if (pid == null) return null;
    return { pid, requests: p.requests || 0, saved: p.tokens_saved || 0, input: p.total_input_tokens || 0 };
  } catch {
    return null;
  }
}

async function readSavingsLog(projectPath) {
  const raw = await fs.promises.readFile(path.join(projectPath, '.hydroclaw', SAVINGS_LOG), 'utf8').catch(() => '');
  return raw.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

/**
 * Append what Headroom saved for this study since the last record, with the tokens the provider counted for
 * the turn (sent), so the share saved is measured against what the agents actually sent. Turns while
 * Headroom is off or not running are not recorded. Records of one study run one at a time.
 */
export function recordHeadroomSavings(projectPath, sent = 0) {
  const name = headroomProject(projectPath);
  const { port, enabled } = readHeadroomSettings();
  if (!name || !enabled || !headroomBinary()) return Promise.resolve();
  const next = (recordChains.get(name) || Promise.resolve()).then(async () => {
    const now = await projectSnapshot(port, name);
    if (!now) return;
    const last = (await readSavingsLog(projectPath)).at(-1)?.mark;
    const base = last && last.pid === now.pid ? last : { requests: 0, saved: 0, input: 0 };
    const d = {
      requests: Math.max(0, now.requests - base.requests),
      saved: Math.max(0, now.saved - base.saved),
      sent: Math.max(0, Math.round(sent) || 0),
    };
    if (!d.requests && !d.saved && !d.sent) return;
    await fs.promises.mkdir(path.join(projectPath, '.hydroclaw'), { recursive: true });
    await fs.promises.appendFile(path.join(projectPath, '.hydroclaw', SAVINGS_LOG),
      `${JSON.stringify({ at: new Date().toISOString(), ...d, mark: now })}\n`, 'utf8');
  }).catch((e) => console.warn('[headroom] savings record failed:', e.message));
  recordChains.set(name, next);
  return next;
}

/**
 * What Headroom has saved on one study (proxy and HydroClaw's compressed tool results), from its record;
 * null when there is none. percent is the share of what the agents would have sent without it.
 */
export async function headroomProjectSavings(projectPath) {
  if (!projectPath) return null;
  const rows = await readSavingsLog(projectPath);
  if (!rows.length) return null;
  const saved = rows.reduce((t, r) => t + (r.saved || 0), 0);
  const sent = rows.reduce((t, r) => t + (r.sent || 0), 0);
  const requests = rows.reduce((t, r) => t + (r.requests || 0), 0);
  return { tokensSaved: saved, requests, percent: saved + sent > 0 ? Math.round((1000 * saved) / (saved + sent)) / 10 : 0 };
}

/** For Settings → Environment: installed, on, running, and what it has saved. */
export async function headroomStatus() {
  const settings = readHeadroomSettings();
  const bin = headroomBinary();
  const running = bin ? await healthy(settings.port) : false;
  let savings = null;
  if (running) {
    const life = (await lifetimeSavings(settings.port))?.lifetime;
    if (life) savings = { requests: life.requests ?? 0, tokensSaved: life.tokens_saved ?? 0 };
  }
  return { installed: !!bin, ...settings, running, url: running ? baseUrl(settings.port) : null, savings, error: lastError, setup: 'npm run setup:headroom' };
}
