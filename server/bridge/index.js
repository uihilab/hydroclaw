/**
 * Messaging bridge: work with a study's agent from Discord, Telegram, Slack or
 * WhatsApp while HydroClaw runs on this computer.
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
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { queryClaudeSDK, abortClaudeSDKSession, isClaudeSDKSessionActive, resolveToolApproval } from '../claude-sdk.js';
import { queryCodex, abortCodexSession, isCodexSessionActive } from '../openai-codex.js';
import { spawnGemini, abortGeminiSession, isGeminiSessionActive } from '../gemini-cli.js';
import { runAgent, abortAgentSession, isAgentSessionActive } from '../agent/loop.js';
import { getProjects } from '../projects.js';
import { providerFor } from '../utils/agent-prefs.js';

const CONFIG = path.join(os.homedir(), '.hydroclaw', 'bridge.json');
const STATE = path.join(os.homedir(), '.hydroclaw', 'bridge-state.json');
const MASK = '••••';
const ACTIVITY_EVERY_MS = 4000;
// With tool activity hidden, a turn this long gets one note that it is still working.
const WORKING_NOTE_MS = 20000;
export const PROVIDERS = ['claude', 'codex', 'gemini', 'openai', 'openai-compatible'];
// Claude may use these without asking; anything that writes, runs commands or
// runs a plan is asked in the chat as Allow/Deny.
const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'TodoWrite',
  'mcp__hydroclaw__get_study', 'mcp__hydroclaw__find_tools', 'mcp__hydroclaw__notify_user'];
const PROVIDER_NAME = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity (Gemini)', openai: 'OpenAI (API key)', 'openai-compatible': 'Custom endpoint' };

/**
 * The chat apps. secrets: config fields shown masked in the browser. user: the
 * form of an allowed user's id, and where to find it. dm: the chat id that
 * reaches a user directly. start: connects the app and registers its adapter.
 */
export const APPS = {
  discord: {
    label: 'Discord', secrets: ['token'], fields: {},
    user: /^\d+$/, userHelp: 'numeric user ids. In Discord: Settings → Advanced → Developer Mode on, then right-click your name → Copy User ID.',
    dm: (u) => `dm:${u}`,
    start: async (c) => (await import('./discord.js')).startDiscord(c),
  },
  telegram: {
    label: 'Telegram', secrets: ['token'], fields: {},
    user: /^\d+$/, userHelp: 'numeric user ids. Message @userinfobot in Telegram to get yours.',
    dm: (u) => u,
    start: async (c) => (await import('./telegram.js')).startTelegram(c),
  },
  slack: {
    label: 'Slack', secrets: ['token', 'appToken'], fields: {},
    user: /^[UW][A-Z0-9]{6,}$/, userHelp: 'Slack member ids such as U012AB3CD. In Slack: your profile → ⋮ → Copy member ID.',
    dm: (u) => `dm:${u}`,
    start: async (c) => (await import('./slack.js')).startSlack(c),
  },
  whatsapp: {
    label: 'WhatsApp', secrets: ['token', 'appSecret'], fields: { phoneNumberId: '', verifyToken: '' },
    user: /^\d{7,15}$/, userHelp: 'phone numbers with country code, digits only, such as 15551234567.',
    dm: (u) => u,
    start: async (c) => (await import('./whatsapp.js')).startWhatsApp(c),
  },
};

const DEFAULTS = {
  ...Object.fromEntries(Object.entries(APPS).map(([name, a]) => [name,
    { enabled: false, ...Object.fromEntries(a.secrets.map((s) => [s, ''])), ...a.fields, allowedUsers: [] }])),
  defaults: { study: '', provider: 'claude' },
  show: { activity: false, thinking: false },
};

const adapters = new Map();   // name → { send(chatId, text, files?), askApproval(chatId, req), stop() }
const status = new Map();     // name → { connected, error, user }
const running = new Map();    // chat key → { provider, sessionId }
// Sends a message to every open HydroClaw window (set by the server).
let toApp = () => {};
export function setAppBroadcast(fn) { toApp = fn; }
// While a chat's turn runs, the app reloads the conversation at most this often.
const APP_REFRESH_MS = 2000;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

export async function readConfig() {
  const c = await readJson(CONFIG, {});
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, { ...DEFAULTS[k], ...(c[k] || {}) }]));
}

/** Config as the browser sees it: tokens masked, connection status added. */
export async function publicConfig() {
  const c = await readConfig();
  const masked = Object.fromEntries(Object.entries(APPS).map(([name, a]) => [name,
    { ...c[name], ...Object.fromEntries(a.secrets.map((s) => [s, c[name][s] ? MASK : ''])) }]));
  return { ...c, ...masked, status: Object.fromEntries(status) };
}

export async function saveConfig(input) {
  const prev = await readConfig();
  const ids = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map((x) => String(x).trim()).filter(Boolean))];
  const channel = (name) => {
    const app = APPS[name];
    const x = { ...prev[name], ...(input[name] || {}) };
    // A masked secret from the browser keeps the stored one.
    for (const s of app.secrets) {
      if (x[s] === MASK) x[s] = prev[name][s];
      x[s] = String(x[s] || '').trim().replace(/^(Bot|Bearer)\s+/i, '');
    }
    for (const f of Object.keys(app.fields)) x[f] = String(x[f] || '').trim();
    // WhatsApp numbers are often written with + and spaces; Slack ids are upper case.
    x.allowedUsers = ids(x.allowedUsers).map((u) => (name === 'whatsapp' ? u.replace(/^\+/, '') : name === 'slack' ? u.toUpperCase() : u));
    if (x.enabled && !x.token) throw new Error(`${name}: ${name === 'whatsapp' ? 'an access token' : 'a bot token'} is needed`);
    if (x.enabled && !x.allowedUsers.length) throw new Error(`${name}: list at least one allowed user; the bridge answers no one else`);
    if (x.enabled && name === 'slack') {
      if (!x.token.startsWith('xoxb-')) throw new Error('slack: the bot token starts with xoxb- (OAuth & Permissions → Bot User OAuth Token)');
      if (!x.appToken.startsWith('xapp-')) throw new Error('slack: the app-level token starts with xapp- (Basic Information → App-Level Tokens, scope connections:write)');
    }
    if (x.enabled && name === 'whatsapp') {
      if (!/^\d+$/.test(x.phoneNumberId)) throw new Error('whatsapp: the phone number ID is the number shown under WhatsApp → API Setup, not the phone number itself');
      if (!x.appSecret) throw new Error('whatsapp: the app secret is needed to check that messages come from Meta (App settings → Basic → App secret)');
    }
    // Meta sends this back when it checks the webhook; generated once.
    if (name === 'whatsapp' && !x.verifyToken) x.verifyToken = crypto.randomBytes(16).toString('hex');
    // The developer portal shows several look-alike strings; only the bot token logs in.
    if (x.enabled && name === 'discord' && x.token.split('.').length !== 3) {
      throw new Error(/^[0-9a-f]{64}$/i.test(x.token)
        ? 'discord: that is the application\'s Public Key, not the bot token. In the developer portal open your application → Bot → Reset Token, and paste the token it shows (three parts separated by dots).'
        : 'discord: that is not a bot token. In the developer portal open your application → Bot → Reset Token, and paste the token it shows (three parts separated by dots).');
    }
    if (x.enabled && name === 'telegram' && !/^\d+:[\w-]+$/.test(x.token)) {
      throw new Error('telegram: that is not a bot token; @BotFather gives one like 123456789:ABC…');
    }
    // Messages are matched on the account id; a username never matches.
    const names = x.allowedUsers.filter((u) => !app.user.test(u));
    if (x.enabled && names.length) {
      throw new Error(`${name}: allowed users must be ${app.userHelp} Not: ${names.join(', ')}`);
    }
    return x;
  };
  const next = {
    ...Object.fromEntries(Object.keys(APPS).map((name) => [name, channel(name)])),
    defaults: { ...prev.defaults, ...(input.defaults || {}) },
    show: { ...prev.show, ...(input.show || {}) },
  };
  if (!PROVIDERS.includes(next.defaults.provider)) throw new Error(`provider must be one of ${PROVIDERS.join(', ')}`);
  await writeJson(CONFIG, next);
  // A study chosen here applies to every chat, including ones that picked
  // another study with !study.
  if (next.defaults.study !== prev.defaults.study) {
    const state = await readJson(STATE, {});
    for (const c of Object.values(state)) { delete c.study; delete c.studySet; c.fresh = false; }
    await writeJson(STATE, state);
  }
  await startBridge();
  return publicConfig();
}

// ── Chats ───────────────────────────────────────────────────────────────────

// Where getProjects lists each provider's conversations.
const SESSION_LISTS = { claude: 'sessions', codex: 'codexSessions', gemini: 'geminiSessions' };
const lastActive = (s) => Date.parse(s.lastActivity || s.updated_at || s.createdAt || s.created_at || 0) || 0;

async function studies() {
  const list = await getProjects(null).catch(() => []);
  return Promise.all(list.map(async (p) => {
    const dir = p.fullPath || p.path;
    // The study area's name (e.g. the gage's place) also identifies a study.
    const brief = JSON.parse(await fs.readFile(path.join(dir, 'workflow_brief.json'), 'utf8').catch(() => '{}'));
    // The study's conversations, newest first, wherever they were started.
    const conversations = [
      ...Object.entries(SESSION_LISTS).flatMap(([provider, key]) => (p[key] || []).map((s) => ({ provider, id: s.id, at: lastActive(s) }))),
      ...(p.agentSessions || []).map((s) => ({ provider: s.provider || 'openai-compatible', id: s.id, at: lastActive(s) })),
    ].filter((c) => PROVIDERS.includes(c.provider)).sort((a, b) => b.at - a.at);
    return { name: p.name, displayName: p.displayName || p.name, path: dir, place: brief.scope?.studyArea?.name || '', conversations };
  }));
}

/**
 * The conversation a chat's next message goes to: the study's latest one, the
 * same thread HydroClaw shows, on the provider it runs on. After !provider the
 * chat stays on that provider's latest conversation; after !new it starts one.
 * A study without conversations starts on its provider from Settings → Agent.
 */
async function conversationFor(chat, study) {
  const latest = chat.providerSet ? study.conversations.find((c) => c.provider === chat.provider) : study.conversations[0];
  const provider = chat.providerSet ? chat.provider : latest?.provider || (await providerFor(study.name)).provider;
  return {
    provider: PROVIDERS.includes(provider) ? provider : 'openai-compatible',
    sessionId: chat.fresh ? null : latest?.id || null,
  };
}

const ACTIVE = { claude: isClaudeSDKSessionActive, codex: isCodexSessionActive, gemini: isGeminiSessionActive };
const busyElsewhere = (provider, id) => !!id && (ACTIVE[provider] || isAgentSessionActive)(id);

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
  const saved = state[key] || {};
  // study: the one chosen in Settings → Messaging, unless this chat chose
  // another with !study. show: Settings, then this chat's !activity / !thinking.
  return { provider: cfg.defaults.provider, sessions: {}, ...saved, study: saved.studySet ? saved.study : cfg.defaults.study,
    showSet: saved.showSet || {}, show: { ...cfg.show, ...(saved.showSet || {}) } };
}

async function saveChat(key, chat) {
  const state = await readJson(STATE, {});
  const { show, ...rest } = chat;
  // A study the chat did not choose is read from Settings each time, not kept.
  if (!rest.studySet) delete rest.study;
  state[key] = rest;
  await writeJson(STATE, state);
}

const HELP = [
  'Send a message to work with the study\'s agent. Commands:',
  '`!studies` list studies · `!study <name>` switch study · `!study auto` follow the study chosen in HydroClaw\'s Settings → Messaging',
  'Messages continue the study\'s latest conversation, the one HydroClaw shows.',
  '`!provider <claude|codex|gemini|openai|openai-compatible>` switch agent · `!provider auto` follow the study again',
  '`!new` start a new conversation · `!stop` stop the running turn · `!status`',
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
    const auto = arg === 'auto';
    const fromSettings = auto ? (await readConfig()).defaults.study : null;
    const s = auto ? (await studies()).find((x) => x.name === fromSettings) : await findStudy(arg);
    if (!s) return say(auto ? 'No study is chosen in Settings → Messaging. Send !study <name>.' : `No study matches "${arg}". Send !studies for the list.`);
    chat.study = s.name;
    chat.studySet = !auto;
    chat.fresh = false;
    await saveChat(key, chat);
    const conv = await conversationFor(chat, s);
    return say(`Now working on **${s.displayName}**. ${conv.sessionId
      ? `Messages continue its latest conversation (${PROVIDER_NAME[conv.provider]}).`
      : `The next message starts its first conversation, with ${PROVIDER_NAME[conv.provider]}.`}`);
  }
  if (cmd === '!provider') {
    if (arg === 'auto') {
      chat.providerSet = false;
      await saveChat(key, chat);
      return say('Messages continue the study\'s latest conversation, whatever agent it runs on.');
    }
    if (!PROVIDERS.includes(arg)) return say(`Choose one of: ${PROVIDERS.join(', ')}, or auto`);
    chat.provider = arg;
    chat.providerSet = true;
    await saveChat(key, chat);
    return say(`Agent: ${PROVIDER_NAME[arg]}. Messages continue the study's latest ${PROVIDER_NAME[arg]} conversation, or start one. !provider auto follows the study again.`);
  }
  if (cmd === '!new') {
    chat.fresh = true;
    await saveChat(key, chat);
    return say('The next message starts a new conversation in the study.');
  }
  if (cmd === '!activity' || cmd === '!thinking') {
    const field = cmd.slice(1);
    chat.show[field] = arg === 'on';
    chat.showSet = { ...chat.showSet, [field]: chat.show[field] };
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
    const conv = s ? await conversationFor(chat, s) : { provider: chat.provider, sessionId: null };
    return say([`Study: ${s ? `${s.displayName} (${chat.studySet ? 'chosen here with !study' : 'from Settings → Messaging'})` : 'none (send !study <name>)'}`, `Agent: ${PROVIDER_NAME[conv.provider]}`,
      `Conversation: ${conv.sessionId || 'new'}`, `Running: ${running.has(key) ? 'yes' : 'no'}`,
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
  constructor({ adapter, chatId, show, onSession, onDone, onMessage = () => {} }) {
    Object.assign(this, { adapter, chatId, show, onSession, onDone, onMessage });
    this.sessionId = null;
    this.text = '';
    this.codexText = new Map();
    this.activity = [];
    this.toolIds = new Set();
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
      else if (b.type === 'tool_use' && !(b.id && this.toolIds.has(b.id))) {
        if (b.id) this.toolIds.add(b.id);
        this.activityLine(describeTool(b.name, b.input));
      }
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
    this.onMessage();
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
  const { provider, sessionId } = await conversationFor(chat, study);
  if (busyElsewhere(provider, sessionId)) return adapter.send(chatId, 'The study\'s agent is answering a request in HydroClaw. Send this again when it finishes, or !new to start a separate conversation.');
  const run = { provider, sessionId };
  running.set(key, run);
  // The app shows the same conversation: it reloads it while the turn runs
  // and once more when it ends, so the chat's messages appear there too.
  let lastRefresh = 0;
  const refreshApp = (now = false) => {
    if (!run.sessionId || (!now && Date.now() - lastRefresh < APP_REFRESH_MS)) return;
    lastRefresh = Date.now();
    toApp({ type: 'session-external-update', sessionId: run.sessionId, provider, projectPath: study.path });
  };

  // Messages arrive by phone, often short: say where they came from. HydroClaw
  // hides [Context: …] when it shows the conversation.
  const command = `[Context: Sent from ${APPS[adapterName].label}; the user reads your reply there and is often away. When they ask you to run something, run it now: run_plan waits for the run, and your reply reaches them when it ends. Keep replies short, and use notify_user to show a figure or result.]\n${text}`;
  const writer = new BridgeWriter({
    adapter, chatId, show: chat.show,
    onSession: async (id) => {
      run.sessionId = id;
      // A conversation started by !new is now the study's latest.
      const saved = await chatState(key);
      if (saved.fresh) {
        saved.fresh = false;
        await saveChat(key, saved);
      }
    },
    onDone: () => running.delete(key),
    onMessage: () => refreshApp(),
  });
  const options = {
    projectPath: study.path, cwd: study.path, sessionId, resume: Boolean(sessionId), sessionMode: 'research',
    permissionMode: 'default', toolsSettings: { allowedTools: READ_ONLY_TOOLS, disallowedTools: [], skipPermissions: false },
  };
  adapter.typing?.(chatId);
  const note = setTimeout(() => {
    if (!writer.finished && !chat.show.activity) adapter.send(chatId, 'Working on it; I\'ll reply here when it\'s done. !status checks on it, !stop cancels.');
  }, WORKING_NOTE_MS);
  try {
    if (provider === 'claude') await queryClaudeSDK(command, options, writer);
    else if (provider === 'codex') await queryCodex(command, options, writer);
    else if (provider === 'gemini') await spawnGemini(command, options, writer);
    else await runAgent(command, { projectPath: study.path, sessionId, provider: 'openai-compatible', endpointId: provider === 'openai' ? 'openai' : undefined }, writer);
  } catch (e) {
    adapter.send(chatId, `⚠️ ${e.message}`);
  } finally {
    clearTimeout(note);
    writer.finish();
    refreshApp(true);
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
  const cfg = await readConfig();
  const abs = files.map((f) => (path.isAbsolute(f) ? f : path.join(projectPath, f)));
  for (const f of abs) {
    if (!path.resolve(f).startsWith(path.resolve(projectPath))) return { ok: false, error: `${f} is outside the study` };
  }
  const targets = Object.entries(state).filter(([, c]) => study && (c.studySet ? c.study : cfg.defaults.study) === study.name).map(([k]) => k);
  if (!targets.length) {
    for (const name of adapters.keys()) for (const u of cfg[name].allowedUsers) targets.push(`${name}:${APPS[name].dm(u)}`);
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
      await a.send(APPS[name].dm(u), 'HydroClaw is connected. Send !help to see what you can do.');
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
  for (const [name, app] of Object.entries(APPS)) {
    if (cfg[name].enabled) await app.start(cfg[name]).catch((e) => setStatus(name, { connected: false, error: e.message }));
  }
}
