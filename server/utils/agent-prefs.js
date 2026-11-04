/**
 * Which provider runs the agent. Settings → Agent marks one as preferred, and
 * a study keeps the provider last picked for a new conversation in it; with
 * neither, the first signed-in assistant is used. Kept in
 * ~/.hydroclaw/agent-preferences.json so every browser and the server's own
 * calls (literature digests) see the same choice.
 */
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { checkClaudeCredentials, checkCodexCredentials, checkGeminiCredentials } from '../routes/cli-auth.js';
import { readEndpoints } from '../agent/endpoints.js';

const FILE = path.join(os.homedir(), '.hydroclaw', 'agent-preferences.json');
// The providers a conversation can run on (the new-conversation picker).
export const CHAT_PROVIDERS = ['claude', 'codex', 'gemini', 'openai-compatible', 'ollama', 'lmstudio', 'groq', 'together', 'mistral', 'fireworks'];
// Tried in this order when nothing is preferred.
const SIGNED_IN_ORDER = ['claude', 'codex', 'gemini', 'openai-compatible'];

export async function readPrefs() {
  const p = await fs.readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}));
  const projects = Object.fromEntries(Object.entries(p.projects || {}).filter(([, v]) => CHAT_PROVIDERS.includes(v)));
  return { preferred: CHAT_PROVIDERS.includes(p.preferred) ? p.preferred : null, projects };
}

/** {preferred} sets (null clears) the default; {project, provider} sets (null clears) a study's own provider. */
export async function savePrefs({ preferred, project, provider } = {}) {
  const check = (id) => {
    if (!CHAT_PROVIDERS.includes(id)) throw new Error(`Unknown provider "${id}"`);
    return id;
  };
  const p = await readPrefs();
  if (preferred !== undefined) p.preferred = preferred === null ? null : check(preferred);
  if (project) {
    if (provider) p.projects[project] = check(provider);
    else delete p.projects[project];
  }
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(p, null, 2));
  return p;
}

let signedInCache = null;
/** The signed-in assistants and the saved endpoint, checked at most once a minute. */
export async function signedIn({ refresh = false } = {}) {
  if (!refresh && signedInCache && Date.now() - signedInCache.at < 60000) return signedInCache.value;
  const [claude, codex, gemini, cfg] = await Promise.all([
    checkClaudeCredentials().catch(() => null),
    checkCodexCredentials().catch(() => null),
    checkGeminiCredentials().catch(() => null),
    readEndpoints().catch(() => ({ endpoints: [] })),
  ]);
  const value = {
    claude: !!claude?.authenticated,
    codex: !!codex?.authenticated,
    gemini: !!gemini?.authenticated,
    'openai-compatible': !!cfg.endpoints?.some((e) => e.id === cfg.active),
  };
  signedInCache = { at: Date.now(), value };
  return value;
}

/** The provider a study's new conversations start with, and where that choice came from. */
export async function providerFor(project) {
  const prefs = await readPrefs();
  if (project && prefs.projects[project]) return { provider: prefs.projects[project], source: 'study' };
  if (prefs.preferred) return { provider: prefs.preferred, source: 'preferred' };
  const ready = await signedIn();
  const first = SIGNED_IN_ORDER.find((id) => ready[id]);
  return first ? { provider: first, source: 'signed-in' } : { provider: 'claude', source: 'none' };
}
