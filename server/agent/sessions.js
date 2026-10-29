/**
 * Chat sessions of HydroClaw's own agent loop, stored per project in
 * .hydroclaw/agent-sessions/<id>.jsonl using Claude's transcript entry shape
 * ({type, message: {role, content}, timestamp}) so the existing chat history
 * renderer shows them, tool calls included.
 */
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

const dir = (projectPath) => path.join(projectPath, '.hydroclaw', 'agent-sessions');
const fileFor = (projectPath, sessionId) => path.join(dir(projectPath), `${String(sessionId).replace(/[^A-Za-z0-9_-]/g, '')}.jsonl`);
const CONTEXT_PREFIX = /^(\[Context:[^\]]*\]\s*)+/;

export async function appendEntries(projectPath, sessionId, entries) {
  await fs.mkdir(dir(projectPath), { recursive: true });
  const stamp = new Date().toISOString();
  const lines = entries.map((e) => JSON.stringify({ uuid: crypto.randomUUID(), timestamp: stamp, sessionId, ...e })).join('\n');
  await fs.appendFile(fileFor(projectPath, sessionId), `${lines}\n`, 'utf8');
}

// A long session's older part, summarized by the model ({upTo, text}): entries
// before upTo are sent as this summary instead of word for word.
const summaryFor = (projectPath, sessionId) => fileFor(projectPath, sessionId).replace(/\.jsonl$/, '.summary.json');

export async function readSummary(projectPath, sessionId) {
  return JSON.parse(await fs.readFile(summaryFor(projectPath, sessionId), 'utf8').catch(() => 'null'));
}

export async function writeSummary(projectPath, sessionId, summary) {
  await fs.mkdir(dir(projectPath), { recursive: true });
  await fs.writeFile(summaryFor(projectPath, sessionId), JSON.stringify(summary, null, 2), 'utf8');
}

export async function readEntries(projectPath, sessionId) {
  const raw = await fs.readFile(fileFor(projectPath, sessionId), 'utf8').catch(() => '');
  return raw.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export const userText = (entry) => {
  const c = entry?.message?.content;
  return typeof c === 'string' ? c.replace(CONTEXT_PREFIX, '').trim() : '';
};

/** Session list for the sidebar (newest first). */
export async function listAgentSessions(projectPath) {
  const files = await fs.readdir(dir(projectPath)).catch(() => []);
  const sessions = [];
  for (const f of files.filter((n) => n.endsWith('.jsonl'))) {
    const full = path.join(dir(projectPath), f);
    const [stat, entries] = await Promise.all([fs.stat(full), readEntries(projectPath, f.slice(0, -6))]);
    const first = entries.find((e) => e.type === 'user' && userText(e));
    const summary = first ? userText(first).split('\n')[0].slice(0, 80) : 'Agent session';
    sessions.push({
      id: f.slice(0, -6),
      summary,
      name: summary,
      provider: first?.provider || 'openai-compatible',
      model: first?.model || null,
      createdAt: stat.birthtime.toISOString(),
      lastActivity: stat.mtime.toISOString(),
      messageCount: entries.filter((e) => e.type === 'user' && userText(e)).length,
      projectPath,
    });
  }
  return sessions.sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
}

/** History for the chat view, paginated like the other providers. */
export async function getAgentSessionMessages(projectPath, sessionId, limit = null, offset = 0) {
  const messages = await readEntries(projectPath, sessionId);
  if (limit === null) return messages;
  const total = messages.length;
  const start = Math.max(0, total - offset - limit);
  return { messages: messages.slice(start, total - offset), total, hasMore: start > 0, offset, limit };
}
