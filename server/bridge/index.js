/**
 * Messaging bridge: work with a study's agent from Discord or Telegram while
 * HydroClaw runs on this computer.
 *
 * A message from an allow-listed account becomes a prompt in the study's agent
 * session (the same sessions the app lists, so work moves freely between the
 * chat app and HydroClaw). The reply comes back when the turn ends; the
 * agent's activity (tool calls) and thinking come back too when switched on.
 * Claude's tool approvals are asked as Allow/Deny buttons. The agent's
 * notify_user tool sends a result or figure and asks for feedback, and the
 * next message continues the same session.
 *
 * Config: ~/.hydroclaw/bridge.json (tokens stay on this computer and are not
 * sent back to the browser). Chat state: ~/.hydroclaw/bridge-state.json.
 */
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { queryClaudeSDK, abortClaudeSDKSession, resolveToolApproval } from '../claude-sdk.js';
import { queryCodex, abortCodexSession } from '../openai-codex.js';
import { spawnGemini, abortGeminiSession } from '../gemini-cli.js';
import { runAgent, abortAgentSession } from '../agent/loop.js';
import { getProjects } from '../projects.js';

const CONFIG = path.join(os.homedir(), '.hydroclaw', 'bridge.json');
const STATE = path.join(os.homedir(), '.hydroclaw', 'bridge-state.json');
const MASK = '••••';
const ACTIVITY_EVERY_MS = 4000;
export const PROVIDERS = ['claude', 'codex', 'gemini', 'openai', 'openai-compatible'];
// Claude may use these without asking; anything that writes, runs commands or
// runs a plan is asked in the chat as Allow/Deny.
const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'TodoWrite',
  'mcp__hydroclaw__get_study', 'mcp__hydroclaw__find_tools', 'mcp__hydroclaw__notify_user'];
const PROVIDER_NAME = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity (Gemini)', openai: 'OpenAI (API key)', 'openai-compatible': 'Custom endpoint' };

const DEFAULTS = {
  discord: { enabled: false, token: '', allowedUsers: [] },
  telegram: { enabled: false, token: '', allowedUsers: [] },
  defaults: { study: '', provider: 'claude' },
  show: { activity: true, thinking: false },
};

const adapters = new Map();   // name → { send(chatId, text, files?), askApproval(chatId, req), stop() }
const status = new Map();     // name → { connected, error, user }
const running = new Map();    // chat key → { provider, sessionId }

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

export async function readConfig() {
  const c = await readJson(CONFIG, {});
  return {
    discord: { ...DEFAULTS.discord, ...(c.discord || {}) },
    telegram: { ...DEFAULTS.telegram, ...(c.telegram || {}) },
    defaults: { ...DEFAULTS.defaults, ...(c.defaults || {}) },
    show: { ...DEFAULTS.show, ...(c.show || {}) },
  };
}

/** Config as the browser sees it: tokens masked, connection status added. */
export async function publicConfig() {
  const c = await readConfig();
  const mask = (x) => ({ ...x, token: x.token ? MASK : '' });
  return { ...c, discord: mask(c.discord), telegram: mask(c.telegram), status: Object.fromEntries(status) };
}

export async function saveConfig(input) {
  const prev = await readConfig();
  const ids = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map((x) => String(x).trim()).filter(Boolean))];
  const channel = (name) => {
    const x = { ...prev[name], ...(input[name] || {}) };
    // A masked token from the browser keeps the stored one.
    if (x.token === MASK) x.token = prev[name].token;
    x.allowedUsers = ids(x.allowedUsers);
    if (x.enabled && !x.token) throw new Error(`${name}: a bot token is needed`);
    if (x.enabled && !x.allowedUsers.length) throw new Error(`${name}: list at least one allowed user id; the bridge answers no one else`);
    return x;
  };
  const next = {
    discord: channel('discord'),
    telegram: channel('telegram'),
    defaults: { ...prev.defaults, ...(input.defaults || {}) },
    show: { ...prev.show, ...(input.show || {}) },
  };
  if (!PROVIDERS.includes(next.defaults.provider)) throw new Error(`provider must be one of ${PROVIDERS.join(', ')}`);
  await writeJson(CONFIG, next);
  await startBridge();
  return publicConfig();
}

// ── Chats ───────────────────────────────────────────────────────────────────

async function studies() {
  const list = await getProjects(null).catch(() => []);
  return Promise.all(list.map(async (p) => {
    const dir = p.fullPath || p.path;
    // The study area's name (e.g. the gage's place) also identifies a study.
    const brief = JSON.parse(await fs.readFile(path.join(dir, 'workflow_brief.json'), 'utf8').catch(() => '{}'));
    return { name: p.name, displayName: p.displayName || p.name, path: dir, place: brief.scope?.studyArea?.name || '' };
  }));
}

/** A study by its number in !studies, its name, or words of its name or place. */
async function findStudy(query) {
  const q = String(query || '').trim().toLowerCase();
  const all = await studies();
  if (/^\d+$/.test(q)) return all[Number(q) - 1] || null;
  const words = q.split(/\s+/).filter(Boolean);
  const text = (s) => `${s.name} ${s.displayName} ${s.place}`.toLowerCase();
  return all.find((s) => s.name.toLowerCase() === q || s.displayName.toLowerCase() === q)
    || all.find((s) => words.length && words.every((w) => text(s).includes(w))) || null;
}

async function chatState(key) {
  const state = await readJson(STATE, {});
  const cfg = await readConfig();
  return { study: cfg.defaults.study, provider: cfg.defaults.provider, sessions: {}, show: { ...cfg.show }, ...(state[key] || {}) };
}

async function saveChat(key, chat) {
  const state = await readJson(STATE, {});
  state[key] = chat;
  await writeJson(STATE, state);
}

const HELP = [
  'Send a message to work with the study\'s agent. Commands:',
  '`!studies` list studies · `!study <name>` switch study',
  '`!provider <claude|codex|gemini|openai|openai-compatible>` switch agent',
  '`!new` start a new session · `!stop` stop the running turn · `!status`',
  '`!activity on|off` tool calls as they happen · `!thinking on|off` the agent\'s reasoning',
].join('\n');

/** One incoming message from an allow-listed user. */
export async function handleMessage(adapterName, chatId, text) {
  const adapter = adapters.get(adapterName);
  const key = `${adapterName}:${chatId}`;
  const say = (t, files) => adapter.send(chatId, t, files);
  const chat = await chatState(key);
  // Telegram commands start with /; both work.
  const [cmd, ...rest] = text.trim().replace(/^\//, '!').split(/\s+/);
  const arg = rest.join(' ');

  if (cmd === '!help' || cmd === '!start') return say(HELP);
  if (cmd === '!studies') {
    const list = await studies();
    return say(list.length ? list.map((s, i) => `${i + 1}. ${s.displayName}${s.place ? ` (${s.place})` : ''}${s.name === chat.study ? '  ← current' : ''}`).join('\n') : 'No studies yet. Create one in HydroClaw.');
  }
  if (cmd === '!study') {
    const s = await findStudy(arg);
    if (!s) return say(`No study matches "${arg}". Send !studies for the list.`);
    chat.study = s.name;
    await saveChat(key, chat);
    return say(`Now working on **${s.displayName}** with ${PROVIDER_NAME[chat.provider]}.`);
  }
  if (cmd === '!provider') {
    if (!PROVIDERS.includes(arg)) return say(`Choose one of: ${PROVIDERS.join(', ')}`);
    chat.provider = arg;
    await saveChat(key, chat);
    return say(`Agent: ${PROVIDER_NAME[arg]}.`);
  }
  if (cmd === '!new') {
    delete chat.sessions[`${chat.study}|${chat.provider}`];
    await saveChat(key, chat);
    return say('The next message starts a new session.');
  }
  if (cmd === '!activity' || cmd === '!thinking') {
    const field = cmd.slice(1);
    chat.show[field] = arg === 'on';
    await saveChat(key, chat);
    return say(`${field === 'activity' ? 'Tool activity' : 'Thinking'} ${chat.show[field] ? 'on' : 'off'}.`);
  }
  if (cmd === '!stop') {
    const run = running.get(key);
    if (!run) return say('Nothing is running.');
    const stopped = abortRun(run);
    return say(stopped ? 'Stopping.' : 'Could not stop it; it may have just finished.');
  }
  if (cmd === '!status') {
    const s = (await studies()).find((x) => x.name === chat.study);
    const sid = chat.sessions[`${chat.study}|${chat.provider}`];
    return say([`Study: ${s?.displayName || 'none (send !study <name>)'}`, `Agent: ${PROVIDER_NAME[chat.provider]}`,
      `Session: ${sid || 'new'}`, `Running: ${running.has(key) ? 'yes' : 'no'}`,
      `Activity ${chat.show.activity ? 'on' : 'off'} · thinking ${chat.show.thinking ? 'on' : 'off'}`].join('\n'));
  }
  if (cmd.startsWith('!')) return say(`Unknown command. ${HELP}`);
  return runTurn(adapterName, chatId, key, chat, text);
}

function abortRun(run) {
  if (!run.sessionId) return false;
  if (run.provider === 'claude') return abortClaudeSDKSession(run.sessionId);
  if (run.provider === 'codex') return abortCodexSession(run.sessionId);
  if (run.provider === 'gemini') return abortGeminiSession(run.sessionId);
  return abortAgentSession(run.sessionId);
}

// ── Turns ───────────────────────────────────────────────────────────────────

/**
 * Reads the provider's stream (the same messages the browser gets) and turns
 * it into chat messages: the final text, batched tool activity, thinking.
 */
export class BridgeWriter {
  constructor({ adapter, chatId, show, onSession, onDone }) {
    Object.assign(this, { adapter, chatId, show, onSession, onDone });
    this.sessionId = null;
    this.text = '';
    this.codexText = new Map();
    this.activity = [];
    this.timer = null;
    this.finished = false;
  }

  setSessionId(id) {
    if (id && id !== this.sessionId) { this.sessionId = id; this.onSession(id); }
  }

  activityLine(line) {
    if (!this.show.activity) return;
    this.activity.push(line);
    this.timer ??= setTimeout(() => this.flushActivity(), ACTIVITY_EVERY_MS);
  }

  flushActivity() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.activity.length) return;
    const lines = this.activity.splice(0);
    this.adapter.send(this.chatId, lines.map((l) => `› ${l}`).join('\n'));
  }

  thinking(text) {
    if (this.show.thinking && text?.trim()) this.adapter.send(this.chatId, `_${text.trim().slice(0, 1500)}_`);
  }

  blocks(content) {
    for (const b of Array.isArray(content) ? content : []) {
      if (b.type === 'text' && b.text) this.text += b.text;
      else if (b.type === 'tool_use') this.activityLine(describeTool(b.name, b.input));
      else if (b.type === 'thinking') this.thinking(b.thinking);
    }
  }

  send(msg) {
    if (msg.sessionId) this.setSessionId(msg.sessionId);
    const d = msg.data;
    switch (msg.type) {
      case 'session-created': this.setSessionId(msg.sessionId); break;
      case 'claude-response':
        if (d?.type === 'assistant') this.blocks(d.message?.content);
        else if (d?.role === 'assistant') this.blocks(d.content);
        break;
      case 'gemini-response':
        if (d?.type === 'content_block_delta' && d.delta?.text) this.text += d.delta.text;
        else if (d?.role === 'assistant') this.blocks(d.content);
        break;
      case 'codex-response':
        if (d?.itemType === 'agent_message' && !d.isSystemPrompt) this.codexText.set(d.id || 'last', d.message?.content || '');
        else if (d?.itemType === 'command_execution' && d.status === 'in_progress') this.activityLine(`run: ${String(d.command).slice(0, 120)}`);
        else if (d?.itemType === 'mcp_tool_call' && d.status === 'in_progress') this.activityLine(describeTool(d.tool, d.arguments));
        else if (d?.itemType === 'file_change' && d.status === 'completed') this.activityLine(`edited ${(d.changes || []).map((c) => c.path).join(', ')}`);
        break;
      case 'claude-permission-request':
        this.adapter.askApproval(this.chatId, { requestId: msg.requestId, tool: msg.toolName, detail: describeTool(msg.toolName, msg.input) });
        break;
      case 'claude-error': case 'gemini-error': case 'codex-error':
        this.adapter.send(this.chatId, `⚠️ ${String(msg.error || d?.error || 'The agent stopped with an error').slice(0, 1500)}`);
        break;
      case 'claude-complete': case 'gemini-complete': case 'codex-complete': case 'cursor-result':
        this.finish(msg.aborted);
        break;
      default: break;
    }
  }

  finish(aborted) {
    if (this.finished) return;
    this.finished = true;
    this.flushActivity();
    const text = (this.text || [...this.codexText.values()].pop() || '').trim();
    this.adapter.send(this.chatId, aborted ? 'Stopped.' : text || '(The agent finished without a written reply.)');
    this.onDone();
  }
}

function describeTool(name, input = {}) {
  const n = String(name || 'tool').replace(/^mcp__\w+__/, '');
  if (n === 'hydro' && input?.tool) return `hydro ${input.tool}`;
  const target = input?.file_path || input?.path || input?.command || input?.pattern || input?.url || input?.query || '';
  return `${n}${target ? ` ${String(target).slice(0, 100)}` : ''}`;
}

async function runTurn(adapterName, chatId, key, chat, text) {
  const adapter = adapters.get(adapterName);
  if (running.has(key)) return adapter.send(chatId, 'Still working on the last request. Send !stop to cancel it.');
  const study = (await studies()).find((s) => s.name === chat.study);
  if (!study) return adapter.send(chatId, 'Choose a study first: !studies, then !study <name>.');
  const provider = chat.provider;
  const sessKey = `${chat.study}|${provider}`;
  const sessionId = chat.sessions[sessKey] || null;
  const run = { provider, sessionId };
  running.set(key, run);

  // Messages arrive by phone, often short: say where they came from.
  const command = `[Sent from ${adapterName === 'discord' ? 'Discord' : 'Telegram'}; the user reads your reply there. Keep it short, and use notify_user to show a figure or result.]\n${text}`;
  const writer = new BridgeWriter({
    adapter, chatId, show: chat.show,
    onSession: async (id) => {
      run.sessionId = id;
      const fresh = await chatState(key);
      fresh.sessions[sessKey] = id;
      await saveChat(key, fresh);
    },
    onDone: () => running.delete(key),
  });
  const options = {
    projectPath: study.path, cwd: study.path, sessionId, resume: Boolean(sessionId), sessionMode: 'research',
    permissionMode: 'default', toolsSettings: { allowedTools: READ_ONLY_TOOLS, disallowedTools: [], skipPermissions: false },
  };
  adapter.typing?.(chatId);
  try {
    if (provider === 'claude') await queryClaudeSDK(command, options, writer);
    else if (provider === 'codex') await queryCodex(command, options, writer);
    else if (provider === 'gemini') await spawnGemini(command, options, writer);
    else await runAgent(command, { projectPath: study.path, sessionId, provider: 'openai-compatible', endpointId: provider === 'openai' ? 'openai' : undefined }, writer);
  } catch (e) {
    adapter.send(chatId, `⚠️ ${e.message}`);
  } finally {
    writer.finish();
  }
}

/** A tool-approval button press from the chat app. */
export function answerApproval(requestId, allow) {
  resolveToolApproval(requestId, { allow, message: allow ? undefined : 'Denied from the messaging app' });
}

// ── notify_user (from the agent) ────────────────────────────────────────────

/**
 * Send a message (and files, e.g. figures) to every chat working on this
 * study; with no such chat, to the allow-listed users directly.
 */
export async function notify({ projectPath, message, files = [] }) {
  if (!adapters.size) return { ok: false, error: 'No messaging app is connected (Settings → Messaging)' };
  const all = await studies();
  const study = all.find((s) => path.resolve(s.path) === path.resolve(projectPath || ''));
  const state = await readJson(STATE, {});
  const abs = files.map((f) => (path.isAbsolute(f) ? f : path.join(projectPath, f)));
  for (const f of abs) {
    if (!path.resolve(f).startsWith(path.resolve(projectPath))) return { ok: false, error: `${f} is outside the study` };
  }
  const targets = Object.entries(state).filter(([, c]) => study && c.study === study.name).map(([k]) => k);
  if (!targets.length) {
    const cfg = await readConfig();
    for (const name of adapters.keys()) for (const u of cfg[name].allowedUsers) targets.push(`${name}:${name === 'discord' ? `dm:${u}` : u}`);
  }
  const header = study ? `**${study.displayName}**\n` : '';
  await Promise.all(targets.map((t) => {
    const [name, ...rest] = t.split(':');
    return adapters.get(name)?.send(rest.join(':'), `${header}${message}`, abs);
  }));
  return { ok: true, sentTo: targets.length };
}

/** A test message to every allow-listed user of every connected app. */
export async function sendTest() {
  if (!adapters.size) return { ok: false, error: 'No messaging app is connected' };
  const cfg = await readConfig();
  let sent = 0;
  for (const [name, a] of adapters) {
    for (const u of cfg[name].allowedUsers) {
      await a.send(name === 'discord' ? `dm:${u}` : u, 'HydroClaw is connected. Send !help to see what you can do.');
      sent += 1;
    }
  }
  return { ok: true, sent };
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

export function registerAdapter(name, adapter) { adapters.set(name, adapter); }
export function setStatus(name, s) { status.set(name, s); }

/** (Re)connect the enabled apps; called at server start and after a settings change. */
export async function startBridge() {
  for (const [name, a] of adapters) { await a.stop?.().catch(() => {}); adapters.delete(name); status.delete(name); }
  const cfg = await readConfig();
  if (cfg.discord.enabled) {
    const { startDiscord } = await import('./discord.js');
    await startDiscord(cfg.discord).catch((e) => setStatus('discord', { connected: false, error: e.message }));
  }
  if (cfg.telegram.enabled) {
    const { startTelegram } = await import('./telegram.js');
    await startTelegram(cfg.telegram).catch((e) => setStatus('telegram', { connected: false, error: e.message }));
  }
}
