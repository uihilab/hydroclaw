// Context compression of HydroClaw's tool results through the local Headroom proxy (server/utils/headroom.js).
// Every agent reads HydroClaw's results through this MCP server, whichever provider runs it, so compressing
// here covers all of them, Antigravity and Gemini included (Headroom's proxy passes their tool outputs
// through unchanged). A large result goes to the proxy's /v1/compress in CCR mode: repeated rows and long
// fields become <<ccr:HASH,…>> markers and the proxy keeps the originals, which headroom_retrieve returns.
// When the proxy is off or unreachable, results go out unchanged.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const SETTINGS_FILE = path.join(os.homedir(), '.hydroclaw', 'headroom.json');
const MIN_CHARS = 1500;      // smaller results are left alone
const MIN_SAVED = 0.15;      // keep the original unless compression saves at least this share
const RETRY_AFTER_MS = 60000; // after a failed call, skip the proxy for a minute

let downUntil = 0;

function proxyUrl(): string | null {
  if (process.env.HYDROCLAW_COMPRESS === 'off') return null;
  let s: any = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { /* defaults */ }
  if (s.enabled === false) return null;
  const port = Number.isInteger(s.port) && s.port > 0 ? s.port : 8787;
  return `http://127.0.0.1:${port}`;
}

export const RETRIEVE_NOTE = '[Compressed by Headroom: each <<ccr:HASH,…>> marker stands for omitted content; call headroom_retrieve {hash: "HASH"} when you need it.]';

// Results the agent acts on in full: the plan it confirms, the study state, run outcomes, the facts a section is
// written from, its own section back. Compressing one only made the agent call headroom_retrieve for the whole of it,
// an extra model call that re-sends the entire context (every retrieve in the Maine runs followed plan_study).
// Compression stays for listings and references the agent skims.
const NEVER_COMPRESS = new Set([
  'get_study', 'check_readiness', 'set_question', 'set_scope', 'find_tools', 'find_data', 'plan_study', 'run_plan', 'notify_user',
  'run_hydro_skill', 'run_hydro_pipeline', 'run_method', 'get_facts', 'write_section', 'record_decision',
  'propose_capability', 'validate_skill', 'register_skills', 'set_budget',
]);

/** The result text, compressed when it is large and compression pays; otherwise unchanged. */
export async function compressToolResult(tool: string, args: unknown, text: string): Promise<string> {
  if (NEVER_COMPRESS.has(tool) || text.length < MIN_CHARS || Date.now() < downUntil) return text;
  const url = proxyUrl();
  if (!url) return text;
  const argText = JSON.stringify(args ?? {});
  // The study the savings are filed under (server/utils/headroom.js headroomProject: its folder name).
  const projectPath = (args as any)?.project_path ?? (args as any)?.args?.project_path;
  const project = typeof projectPath === 'string' && projectPath ? path.basename(path.resolve(projectPath)).trim().slice(0, 128) : '';
  try {
    const r = await fetch(`${url}/v1/compress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(project ? { 'x-headroom-project': encodeURIComponent(project) } : {}) },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        config: { mode: 'ccr' },
        messages: [
          // The call itself, so relevance scoring keeps what the agent asked about.
          { role: 'user', content: `HydroClaw ${tool} ${argText.slice(0, 2000)}` },
          { role: 'assistant', content: null, tool_calls: [{ id: 'hc1', type: 'function', function: { name: tool, arguments: argText } }] },
          { role: 'tool', tool_call_id: 'hc1', content: text },
        ],
      }),
    });
    if (!r.ok) return text;
    const j: any = await r.json();
    const out = j?.messages?.[j.messages.length - 1]?.content;
    if (typeof out !== 'string' || !out || out.length > text.length * (1 - MIN_SAVED)) return text;
    return out.includes('<<ccr:') ? `${out}\n\n${RETRIEVE_NOTE}` : out;
  } catch {
    downUntil = Date.now() + RETRY_AFTER_MS;
    return text;
  }
}

/** The original content behind a <<ccr:HASH,…>> marker. */
export async function retrieveOriginal(hash: string): Promise<any> {
  const url = proxyUrl();
  if (!url) return { ok: false, error: 'Context compression is off, so there is nothing to retrieve.' };
  const key = String(hash || '').replace(/^<<ccr:/, '').split(/[,>]/)[0]?.trim() ?? '';
  try {
    const r = await fetch(`${url}/v1/retrieve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ hash: key }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: `No stored content for ${key}: ${typeof j.detail === 'string' ? j.detail : r.status}. Call the tool that produced it again.` };
    return j.original_content;
  } catch (e: any) {
    return { ok: false, error: `Headroom is not reachable (${e.message}). Call the tool that produced it again.` };
  }
}
