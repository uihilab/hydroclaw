// A study keeps its state on disk (scope, questions, plans, run records), so an
// agent request in a study starts a new provider conversation instead of
// resuming one whose whole history the model re-reads on every call. The chat
// keeps one thread: HydroClaw's session id stays, the provider's new
// conversations are linked to it, and each starts with the previous reply as a
// handoff. HYDROCLAW_FRESH_STUDY_TURNS=0 turns this off.
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

const LINKS = path.join(os.homedir(), '.hydroclaw', 'conversation-threads.json');
const HANDOFF_MAX = 2500;
/** The handoff block, removed again wherever the user's message is shown. */
export const HANDOFF_RE = /^<hydroclaw-handoff>[\s\S]*?<\/hydroclaw-handoff>\s*/;

/** Whether this request continues a conversation in a study (a folder with workflow_brief.json). */
export async function freshStudyTurn(projectPath, sessionId) {
  if (!projectPath || !sessionId || String(sessionId).startsWith('new-session-')) return false;
  if (process.env.HYDROCLAW_FRESH_STUDY_TURNS === '0') return false;
  try { await fs.access(path.join(projectPath, 'workflow_brief.json')); return true; } catch { return false; }
}

/** The new conversation's prompt: a pointer to the study, the agent's previous reply, then the request. */
export function withHandoff(command, previousReply) {
  const prev = String(previousReply || '').trim();
  const clipped = prev.length > HANDOFF_MAX ? `${prev.slice(0, HANDOFF_MAX)}…` : prev;
  return [
    '<hydroclaw-handoff>',
    'This continues an earlier conversation in this study. The study holds its state (scope, questions, plans, results): read it with get_study instead of assuming.',
    ...(clipped ? ['Your previous reply was:', clipped] : []),
    '</hydroclaw-handoff>',
    '',
    command,
  ].join('\n');
}

async function readLinks() {
  try { return JSON.parse(await fs.readFile(LINKS, 'utf8')); } catch { return {}; }
}

/** Record a provider conversation that continues HydroClaw session sessionId. */
export async function linkThread(sessionId, threadId) {
  if (!sessionId || !threadId || threadId === sessionId) return;
  const links = await readLinks();
  const list = links[sessionId] || [];
  if (list.includes(threadId)) return;
  links[sessionId] = [...list, threadId];
  await fs.mkdir(path.dirname(LINKS), { recursive: true });
  await fs.writeFile(LINKS, JSON.stringify(links, null, 2));
}

/** Provider conversations linked to a session, oldest first. */
export async function linkedThreads(sessionId) {
  return (await readLinks())[sessionId] || [];
}

/** Every session's linked conversations: { sessionId: [threadId, ...] }. */
export async function allThreadLinks() {
  return readLinks();
}

/** Every linked conversation id, so session lists can leave them out. */
export async function linkedThreadIds() {
  return new Set(Object.values(await readLinks()).flat());
}
