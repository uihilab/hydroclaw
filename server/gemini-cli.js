import { spawn, execFile } from 'child_process';
import { agyCommand, geminiBackend } from './utils/agent-clis.js';
import crossSpawn from 'cross-spawn';
import { promises as fs } from 'fs';
import path from 'path';
import { freshStudyTurn, withHandoff } from './utils/freshTurns.js';
import os from 'os';
import { createRequestId, waitForToolApproval, matchesToolPermission } from './utils/permissions.js';
import { ensureProjectSkillLinks } from './projects.js';
import { writeProjectTemplates } from './templates/index.js';
import { recordUsage, startTurnGuard } from './utils/usage.js';
import { startTurnWatch } from './utils/turnWatch.js';
import { agyHeadroomEnv, geminiCliHeadroomEnv } from './utils/headroom.js';

// Use cross-spawn on Windows for better command execution
const spawnFunction = process.platform === 'win32' ? crossSpawn : spawn;

let activeGeminiSessions = new Map(); // Track active sessions: { process, heartbeat, sessionId, options, sessionAllowedTools, sessionDisallowedTools }
const GEMINI_DEFAULT_CONTEXT_WINDOW = parseInt(process.env.GEMINI_CONTEXT_WINDOW || process.env.CONTEXT_WINDOW || '2000000', 10);

const GEMINI_TOOL_NAME_MAP = {
  // Official Gemini CLI tool names
  run_shell_command: 'Bash',
  glob: 'Glob',
  grep_search: 'Grep',
  list_directory: 'LS',
  read_file: 'Read',
  read_many_files: 'Read',
  replace: 'Edit',
  write_file: 'Write',
  ask_user: 'AskUserQuestion',
  write_todos: 'TodoWrite',
  enter_plan_mode: 'enter_plan_mode',
  exit_plan_mode: 'exit_plan_mode',
  google_web_search: 'WebSearch',
  web_fetch: 'WebFetch',

  // Backward-compatible aliases seen in older wrappers
  insert_content: 'Edit',
  todo_read: 'TodoRead',
  todo_write: 'TodoWrite',
  task_get: 'TaskGet',
  task_list: 'TaskList',
  task_create: 'TaskCreate',
  task_update: 'TaskUpdate',
  ask_user_question: 'AskUserQuestion'
};

const GEMINI_PLAN_MODE_TOOLS = [
  'read_file',
  'read_many_files',
  'list_directory',
  'glob',
  'grep_search',
  'write_todos',
  'ask_user',
  'enter_plan_mode',
  'exit_plan_mode',
  'google_web_search',
  'web_fetch',
  'activate_skill',
  'save_memory',
  'get_internal_docs'
];

const GEMINI_INTERACTIVE_TOOLS = new Set(['ask_user', 'ask_user_question', 'AskUserQuestion']);
const AGY_MODEL = /^[a-z0-9.-]+-(low|medium|high)$/;
const AGY_GEMINI_FALLBACK = 'gemini-3.8-flash-medium';
let agyModelList = null;

let agyOptionList = null;

/**
 * The Gemini models this agy offers, as picker options ({ value: slug, label }), from `agy models` (read once):
 * the account's own catalog, which HydroClaw's fixed list in shared/modelConstants.js falls behind.
 */
export function agyModelOptions() {
  agyOptionList ??= new Promise((resolve) => {
    execFile(agyCommand(), ['models'], { timeout: 30000, windowsHide: true }, (err, out) => {
      if (err) return resolve([]);
      const opts = String(out).split(/\r?\n/).map((l) => l.trim().split(/\t+|\s{2,}/))
        .filter(([slug]) => AGY_MODEL.test(slug || '') && slug.startsWith('gemini-'))
        .map(([slug, label]) => ({ value: slug, label: label || slug }));
      resolve(opts);
    });
  });
  return agyOptionList;
}

/** Model slugs this agy offers (`agy models`), read once; [] when it cannot be read. */
function agyModels() {
  agyModelList ??= new Promise((resolve) => {
    execFile(agyCommand(), ['models'], { timeout: 30000, windowsHide: true }, (err, out) => {
      resolve(err ? [] : String(out).split(/\r?\n/).map((l) => l.split(/\s+/)[0]).filter((m) => AGY_MODEL.test(m)));
    });
  });
  return agyModelList;
}

/**
 * The model agy runs for the Gemini provider. agy offers other vendors' models
 * too and, without --model, uses whatever was last chosen in it (often a Claude
 * model billed to the user's credits), so a Gemini model is always passed: the
 * chosen Gemini slug when agy has it, otherwise a Gemini model of the same tier (Pro ids → the
 * largest Gemini, others → Flash), at medium effort.
 */
export async function resolveAgyModel(model) {
  const id = String(model || '');
  const list = await agyModels();
  if (AGY_MODEL.test(id) && id.startsWith('gemini-') && (!list.length || list.includes(id))) return id;
  const gemini = list.filter((m) => m.startsWith('gemini-'));
  const tier = /pro|argon/i.test(id) ? gemini.filter((m) => !/flash/.test(m)) : gemini.filter((m) => /flash/.test(m));
  const pool = tier.length ? tier : gemini;
  return pool.find((m) => m.endsWith('-medium')) || pool[0] || AGY_GEMINI_FALLBACK;
}

// HydroClaw's own MCP tools (core/src/mcp_server.ts) are the scaffold a study
// runs on, so they never wait for approval; nor does agy reading their
// descriptions (~/.gemini/antigravity-cli/mcp/hydroclaw/<tool>.json), which it
// does before each call. Without this, every call waited for a click and a
// missed one (TOOL_APPROVAL_TIMEOUT_MS) aborted the turn.
const HYDROCLAW_TOOLS = new Set([
  'hydro', 'describe_capability', 'find_apps', 'find_tools', 'get_environment', 'get_study', 'inspect_source', 'list_datasets',
  'list_hydro_skills', 'list_recipes', 'notify_user', 'plan_study', 'promote_skill', 'propose_capability', 'record_decision',
  'register_dataset', 'register_skills', 'register_source', 'retrieve_methods', 'run_hydro_pipeline', 'run_hydro_skill',
  'run_method', 'run_plan', 'save_recipe', 'set_budget', 'set_question', 'set_references', 'set_scope', 'trace_output', 'validate_skill', 'write_section',
]);
// Reading inside the study's own folder needs no approval either; writes and
// shell commands still ask.
const READ_ONLY_TOOLS = new Set(['read_file', 'read_many_files', 'list_directory', 'glob', 'grep_search']);
const insideFolder = (root, p) => {
  if (typeof p !== 'string' || !p) return false;
  const rel = path.relative(path.resolve(root), path.resolve(root, p));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
};
const readsInside = (root, input = {}) => {
  const paths = [input.file_path, input.path, input.absolute_path, input.dir_path, input.directory, ...(Array.isArray(input.paths) ? input.paths : [])]
    .filter((p) => typeof p === 'string' && p);
  // glob and grep without a path search the working folder.
  return paths.length ? paths.every((p) => insideFolder(root, p)) : true;
};
const isHydroclawToolDescription = (file) => typeof file === 'string'
  && /[\\/]\.gemini[\\/]antigravity-cli[\\/]mcp[\\/]hydroclaw[\\/][a-z_]+\.json$/i.test(file);
// A plain listing of that folder (dir, ls or Get-ChildItem of the folder,
// nothing else in the command), which agy runs to find the tools; approved
// by the user like reading the descriptions.
const HYDROCLAW_TOOLS_DIR = /[\\/]\.gemini[\\/]antigravity-cli[\\/]mcp[\\/]hydroclaw[\\/]?$/i;
const LISTING = /^\s*(?:dir|ls|Get-ChildItem)(?:\s+-Path)?\s+(?:"([^"|;&<>$`]+)"|'([^'|;&<>$`]+)'|([^\s"'|;&<>$`]+))\s*$/i;
const listsHydroclawTools = (toolName, input) => {
  const dir = ['list_directory', 'ls'].includes(toolName) ? input?.dir_path || input?.path || input?.directory : null;
  if (dir) return HYDROCLAW_TOOLS_DIR.test(String(dir));
  if (!['run_shell_command', 'Bash'].includes(toolName)) return false;
  const m = String(input?.command_line || input?.command || '').match(LISTING);
  return !!m && HYDROCLAW_TOOLS_DIR.test(m[1] || m[2] || m[3]);
};
// agy saves a long tool result to its own brain folder and reads it back:
// the output of a call it just made, nothing else (approved by the user).
const isAgyStepOutput = (file) => typeof file === 'string'
  && /[\\/]\.gemini[\\/]antigravity-cli[\\/]brain[\\/][0-9a-f-]+[\\/]\.system_generated[\\/]steps[\\/]\d+[\\/]output\.txt$/i.test(file);
const GEMINI_PLAN_BLOCKED_TOOLS = new Set([
  'run_shell_command',
  'write_file',
  'replace',
  'insert_content',
  'undo',
  'complete_task',
  'Bash',
  'Write',
  'Edit'
]);

function normalizeGeminiToolName(name) {
  if (!name || typeof name !== 'string') return name;
  const normalized = name.trim();
  return GEMINI_TOOL_NAME_MAP[normalized] || normalized;
}

function ensurePlanModeAllowedTools(allowedTools = []) {
  const merged = new Set(allowedTools);
  for (const tool of GEMINI_PLAN_MODE_TOOLS) {
    merged.add(tool);
    const alias = GEMINI_TOOL_NAME_MAP[tool];
    if (alias) merged.add(alias);
  }
  return Array.from(merged);
}

function isLikelyMultiStepRequest(command) {
  const text = String(command || '').trim();
  if (!text) return false;

  const numberedSteps = (text.match(/^\s*\d+\.\s+/gm) || []).length;
  const bulletSteps = (text.match(/^\s*[-*]\s+/gm) || []).length;
  const explicitMultiStep = /\b(multi[- ]step|step by step|several tasks|task list|pipeline)\b/i.test(text);
  const transitionWords = (text.match(/\b(first|then|next|after that|finally)\b/gi) || []).length;

  return numberedSteps >= 2 || bulletSteps >= 2 || explicitMultiStep || transitionWords >= 2;
}

function isAllowedBeforeTodos(rawToolName) {
  const normalized = String(rawToolName || '').trim().toLowerCase();
  return [
    'write_todos',
    'todo_write',
    'activate_skill',
    'enter_plan_mode'
  ].includes(normalized);
}

function stripInternalContextPrefix(text) {
  if (typeof text !== 'string') return '';
  let cleaned = text;
  const contextPrefixPattern = /^\s*\[Context:[^\]]*]\s*(?:\r?\n\s*)*/i;
  while (contextPrefixPattern.test(cleaned)) {
    cleaned = cleaned.replace(contextPrefixPattern, '');
  }
  return cleaned;
}

function sanitizePersistedGeminiContent(content) {
  if (typeof content === 'string') {
    return stripInternalContextPrefix(content);
  }

  if (Array.isArray(content)) {
    return content.map((part) => {
      if (part && typeof part === 'object' && typeof part.text === 'string') {
        return { ...part, text: stripInternalContextPrefix(part.text) };
      }
      return part;
    });
  }

  return content;
}

function summarizeGeminiErrorOutput(rawErrorOutput, fallbackModel) {
  const text = String(rawErrorOutput || '').trim();
  if (!text) {
    return { summary: 'Gemini request failed.', details: '' };
  }

  const isCapacity429 =
    /status\s+429|Too Many Requests|RESOURCE_EXHAUSTED|MODEL_CAPACITY_EXHAUSTED|No capacity available/i.test(text);
  if (isCapacity429) {
    const modelMatch =
      text.match(/No capacity available for model ([a-zA-Z0-9._-]+)/i) ||
      text.match(/"model"\s*:\s*"([^"]+)"/i) ||
      text.match(/GeminiCLI\/[^\s/]+\/([a-zA-Z0-9._-]+)/i);
    const modelName = modelMatch?.[1] || fallbackModel || 'current model';
    return {
      summary: `Model capacity exhausted for ${modelName} (HTTP 429). Please retry in a moment or switch to a Flash/Lite model.`,
      details: text.slice(0, 12000)
    };
  }

  const concise = text.split('\n').map((line) => line.trim()).find(Boolean) || 'Gemini request failed.';
  return {
    summary: concise.slice(0, 400),
    details: text.slice(0, 12000)
  };
}

function resolveCanonicalProjectFilePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return filePath;
  const trimmed = filePath.trim();
  if (!trimmed) return trimmed;

  // Keep explicit absolute or already-nested paths unchanged.
  if (path.isAbsolute(trimmed) || trimmed.includes('/')) return trimmed;

  const canonicalCandidates = {
    'research_brief.json': ['.pipeline/docs/research_brief.json'],
    'tasks.json': ['.pipeline/tasks/tasks.json'],
    'pipeline_config.json': ['.pipeline/config.json']
  };

  const candidates = canonicalCandidates[trimmed];
  if (!candidates || candidates.length === 0) return trimmed;

  // Prefer canonical pipeline location even when the file is not present yet.
  // This prevents accidental writes to guessed root-level filenames.
  return candidates[0];
}

function normalizeGeminiToolInput(rawToolName, toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return toolInput;
  const normalizedToolName = String(rawToolName || '').toLowerCase();
  const next = { ...toolInput };

  if (next.file_path && typeof next.file_path === 'string') {
    if (
      normalizedToolName === 'read_file' ||
      normalizedToolName === 'write_file' ||
      normalizedToolName === 'replace'
    ) {
      next.file_path = resolveCanonicalProjectFilePath(next.file_path);
    }
  }

  return next;
}

function parseTodosFromMarkdown(markdown) {
  if (!markdown || typeof markdown !== 'string') return [];
  const lines = markdown.split('\n');
  const todos = [];
  for (const line of lines) {
    const m = line.match(/^\s*-\s*\[( |x|X|~|>|-)\]\s+(.+?)\s*$/);
    if (!m) continue;
    const marker = m[1];
    const description = m[2].replace(/<!--.*?-->/g, '').trim();
    if (!description) continue;
    let status = 'pending';
    if (marker.toLowerCase() === 'x') status = 'completed';
    else if (marker === '>' || marker === '~') status = 'in_progress';
    else if (marker === '-') status = 'cancelled';
    todos.push({ description, status });
  }
  return todos;
}

function extractTodosFromShellCommand(command) {
  if (!command || typeof command !== 'string') return [];
  if (!/todos\.md/.test(command)) return [];
  const heredocMatch = command.match(/cat\s*<<\s*EOF\s*>\s*[^\n]*todos\.md\s*\n([\s\S]*?)\nEOF/m);
  if (!heredocMatch) return [];
  return parseTodosFromMarkdown(heredocMatch[1]);
}

async function enrichListDirectoryResult(toolContext, outputText, workingDir) {
  if (!toolContext) return outputText;
  const rawName = String(toolContext.rawToolName || '').toLowerCase();
  if (rawName !== 'list_directory') return outputText;

  const dirInput = String(toolContext.toolInput?.dir_path || toolContext.toolInput?.path || '.');
  const resolvedDir = path.isAbsolute(dirInput)
    ? path.resolve(dirInput)
    : path.resolve(workingDir, dirInput);
  const normalizedRoot = path.resolve(workingDir) + path.sep;
  if (!resolvedDir.startsWith(normalizedRoot) && resolvedDir !== path.resolve(workingDir)) {
    return outputText;
  }

  try {
    const entries = await fs.readdir(resolvedDir, { withFileTypes: true });
    const sortedEntries = [...entries].sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) {
        return a.isDirectory() ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    const visibleEntries = sortedEntries
      .slice(0, 200)
      .map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory()
      }));

    const baseRel = path.relative(workingDir, resolvedDir).replace(/\\/g, '/');
    const relDir = baseRel && baseRel !== '' ? baseRel : '.';
    const items = visibleEntries.map((entry) => {
      const relPath = relDir === '.'
        ? entry.name
        : `${relDir}/${entry.name}`;
      return {
        name: entry.name,
        path: `${relPath}${entry.isDirectory ? '/' : ''}`,
        isDirectory: entry.isDirectory
      };
    });

    return JSON.stringify(
      {
        summary: outputText,
        directory: relDir,
        files: items.map((item) => item.path),
        items,
        total: entries.length,
        truncated: entries.length > visibleEntries.length
      },
      null,
      2
    );
  } catch {
    return outputText;
  }
}

async function handleGeminiImages(command, images, workingDir) {
  const tempImagePaths = [];
  let tempDir = null;
  if (!Array.isArray(images) || images.length === 0) {
    return { modifiedCommand: command, tempImagePaths, tempDir };
  }

  try {
    tempDir = path.join(workingDir || process.cwd(), '.tmp', 'images', Date.now().toString());
    await fs.mkdir(tempDir, { recursive: true });

    for (const [index, image] of images.entries()) {
      const data = String(image?.data || '');
      const matches = data.match(/^data:([^;]+);base64,(.+)$/);
      if (!matches) continue;
      const [, mimeType, base64Data] = matches;
      const ext = mimeType.includes('/') ? mimeType.split('/')[1] : 'bin';
      const originalName = image?.name ? String(image.name).replace(/[^a-zA-Z0-9._-]/g, '_') : null;
      const filename = originalName || `image_${index}.${ext}`;
      const filepath = path.join(tempDir, filename);
      await fs.writeFile(filepath, Buffer.from(base64Data, 'base64'));
      tempImagePaths.push(filepath);
    }

    if (tempImagePaths.length === 0) {
      return { modifiedCommand: command, tempImagePaths, tempDir };
    }

    const note = `\n\n[Attached image files]\n${tempImagePaths.map((p, i) => `${i + 1}. ${p}`).join('\n')}`;
    return { modifiedCommand: `${command}${note}`, tempImagePaths, tempDir };
  } catch (error) {
    console.error('[Gemini] Failed to process images:', error.message);
    return { modifiedCommand: command, tempImagePaths, tempDir };
  }
}

async function cleanupGeminiTempFiles(tempImagePaths, tempDir) {
  if (!Array.isArray(tempImagePaths) || tempImagePaths.length === 0) return;
  for (const imagePath of tempImagePaths) {
    try { await fs.unlink(imagePath); } catch {}
  }
  if (tempDir) {
    try { await fs.rm(tempDir, { recursive: true, force: true }); } catch {}
  }
}

/**
 * Ensures a session directory exists and creates a basic JSONL metadata file if it doesn't.
 * This helps HydroClaw discover the session even if the CLI hasn't written to it yet.
 */
async function syncSessionMetadata(sessionId, projectPath) {
  if (!sessionId || !projectPath) return;
  
  const geminiSessionsDir = path.join(os.homedir(), '.gemini', 'sessions');
  const sessionFile = path.join(geminiSessionsDir, `${sessionId}.jsonl`);
  
  try {
    await fs.mkdir(geminiSessionsDir, { recursive: true });
    
    // Check if file already exists
    try {
      await fs.access(sessionFile);
      // Already exists, we don't want to overwrite real history
      return;
    } catch (e) {
      // File doesn't exist, create it with metadata
      const initialEntry = {
        type: 'session_meta',
        payload: {
          id: sessionId,
          cwd: projectPath,
          timestamp: new Date().toISOString()
        },
        cwd: projectPath, // Compatibility
        timestamp: new Date().toISOString()
      };
      
      await fs.writeFile(sessionFile, JSON.stringify(initialEntry) + '\n', 'utf8');
      console.log(`[Gemini] Synced session metadata to ${sessionFile}`);
    }
  } catch (error) {
    console.error(`[Gemini] Failed to sync session metadata: ${error.message}`);
  }
}

/**
 * Executes a Gemini CLI query
 * @param {string} command - User prompt/command
 * @param {Object} options - Query options
 * @param {Object} ws - WebSocket connection
 * @returns {Promise<void>}
 */
// Antigravity tool names as the Gemini CLI names the chat already renders.
const AGY_TOOL_NAMES = {
  view_file: 'read_file', read_file: 'read_file', write_to_file: 'write_file',
  replace_file_content: 'replace', multi_replace_file_content: 'replace', run_command: 'run_shell_command',
  list_dir: 'list_directory', find_by_name: 'glob', grep_search: 'grep_search',
  search_web: 'google_web_search', read_url_content: 'web_fetch',
};

/** The last assistant message in HydroClaw's transcript of a Gemini/agy session. */
async function lastTranscriptReply(sessionId) {
  try {
    const lines = (await fs.readFile(path.join(os.homedir(), '.gemini', 'sessions', `${sessionId}.jsonl`), 'utf8')).trim().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const e = JSON.parse(lines[i]);
      if (e.role === 'assistant' && typeof e.content === 'string' && e.content.trim()) return e.content;
    }
  } catch { /* no transcript yet */ }
  return '';
}

/**
 * An agy tool call as a Gemini CLI one: MCP calls (call_mcp_tool) under the
 * MCP tool's own name and arguments, PascalCase parameters in snake_case, and
 * the file path where the chat looks for it.
 */
function agyTool(info, fallbackName) {
  const name = info.name || fallbackName;
  if (name === 'call_mcp_tool') {
    const p = info.parameters || {};
    return { name: p.ToolName || name, parameters: p.Arguments || {} };
  }
  const parameters = Object.fromEntries(Object.entries(info.parameters || {})
    .map(([k, v]) => [k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase(), v]));
  parameters.file_path ??= parameters.path ?? parameters.absolute_path ?? parameters.target_file;
  if (parameters.file_path === undefined) delete parameters.file_path;
  return { name: AGY_TOOL_NAMES[name] || name, parameters };
}

/**
 * One Antigravity CLI stream-json event (init, step_update, result) as the
 * Gemini CLI events the handler below understands: init (session id),
 * message (assistant text), tool_use / tool_result, result and status (usage,
 * end of turn), error.
 */
function agyEvents(e, state) {
  const out = [];
  const step = e.step_update || (e.event === 'step_update' ? e : null);
  const result = e.result || (e.event === 'result' ? e : null);
  const cid = step?.conversation_id || result?.conversation_id;
  if (cid && !state.conversationId) {
    state.conversationId = cid;
    out.push({ type: 'init', session_id: cid });
  }
  if (step) {
    if (step.state === 'DONE' && step.usage) {
      const su = step.usage;
      state.tokens += su.total_tokens || 0;
      // By kind, for the mid-turn budget check (a step that gives only a total counts it as fresh input).
      // Antigravity's input_tokens are fresh input only, beside cache_read_tokens (a step reads e.g. 11,025 input
      // and 22,772 cached), as in the turn's result that recordUsage books.
      const split = su.input_tokens != null || su.cache_read_tokens != null || su.output_tokens != null;
      state.usage.input += split ? su.input_tokens || 0 : (su.total_tokens || 0);
      state.usage.cacheRead += split ? su.cache_read_tokens || 0 : 0;
      state.usage.output += split ? (su.output_tokens || 0) + (su.thinking_tokens || 0) : 0;
    }
    const key = `${step.conversation_id || ''}:${step.step_index}`;
    if (step.step_type === 'agent_response' && step.text_delta) {
      out.push({ type: 'message', role: 'assistant', content: step.text_delta });
    } else if (step.step_type === 'tool') {
      const info = step.tool_info || {};
      const id = `agy_${key}`;
      if (!state.tools.has(id)) {
        state.tools.add(id);
        out.push({ type: 'tool_use', id, ...agyTool(info, step.tool_name) });
      }
      if (step.state === 'DONE') {
        const output = info.error ? info.error.message || String(info.error) : info.output;
        out.push({ type: 'tool_result', id, output: output ?? '(no output)', is_error: Boolean(info.error) });
      }
    }
  }
  if (result) {
    if (result.status && result.status !== 'SUCCESS') out.push({ type: 'error', message: result.error || `Antigravity CLI ended with status ${result.status}` });
    const u = result.usage || {};
    out.push({ type: 'result' });
    out.push({ type: 'status', status: 'completed', stats: {
      input_tokens: u.input_tokens || 0, output_tokens: (u.output_tokens || 0) + (u.thinking_tokens || 0),
      cache_read_input_tokens: u.cache_read_tokens || 0, total_tokens: u.total_tokens || 0,
    } });
  }
  return out;
}

export async function spawnGemini(command, options = {}, ws) {
  return new Promise(async (resolve, reject) => {
    const { sessionId, projectPath, cwd, model, images, permissionMode, toolsSettings, sessionMode } = options;
    let capturedSessionId = sessionId;
    let sessionCreatedSent = false;
    let messageStartedSent = false;
    let contentBlockStarted = false;
    let currentBlockIndex = 0;
    let messageBuffer = '';
    // Antigravity stream state; tokens is the turn's running total, shown live in the status bar.
    const agyState = { conversationId: null, tools: new Set(), text: new Map(), tokens: 0, usage: { input: 0, cacheRead: 0, output: 0 }, recorded: false };
    let tempImagePaths = [];
    let tempDir = null;
    // Default: do not hard-require native write_todos.
    // Keep compatibility with markdown/shim flows unless explicitly enabled.
    const requireWriteTodos = Boolean(toolsSettings?.enforceNativeTodos) &&
      (permissionMode === 'plan' || isLikelyMultiStepRequest(command));
    let hasNativeTodoWrite = false;
    const cleanedInitialUserCommand = stripInternalContextPrefix(String(command || ''));
    let initialUserCommandSaved = false;
    let lastSentGeminiErrorSummary = '';
    let policyViolationTriggered = false;
    
    const workingDir = cwd || projectPath || process.cwd();

    // Keep Gemini session bootstrap parity with Claude sessions:
    // ensure skill links and instruction templates exist in project workspace.
    if (workingDir) {
      try {
        await ensureProjectSkillLinks(workingDir);
        await writeProjectTemplates(workingDir);
      } catch (err) {
        console.warn('[gemini-cli] Failed to initialize project skills/templates:', err.message);
      }
    }
    
    // Track allowed/disallowed tools locally for this session
    const sessionAllowedTools = permissionMode === 'plan'
      ? ensurePlanModeAllowedTools([...(toolsSettings?.allowedTools || [])])
      : [...(toolsSettings?.allowedTools || [])];
    const sessionDisallowedTools = [...(toolsSettings?.disallowedTools || [])];
    
    // Build Gemini CLI command
    const backend = await geminiBackend();
    const args = [];
    let promptText = '';
    
    if (sessionId && !sessionId.startsWith('new-session-')) {
      args.push('--resume', sessionId);
    }

    if (command && command.trim()) {
      // const workflowPromptSuffix = [
      //   '',
      //   '[HydroClaw workflow requirements]',
      //   '- Follow project instructions from AGENTS.md / CLAUDE.md when available.',
      //   '- For any request requiring 2+ steps, call write_todos first and keep it updated (one in_progress at a time).',
      //   '- Maintain and update task state in .pipeline/tasks/tasks.json and .pipeline/docs/research_brief.json when progressing pipeline work.',
      //   '- Canonical pipeline files: .pipeline/docs/research_brief.json and .pipeline/tasks/tasks.json. Do not use guessed shortcuts like research_brief.json.',
      //   '- Do not claim a file was updated unless a write/edit tool call succeeded. If a file is missing or a tool failed, explicitly state that failure.',
      //   '- Use todo/task tools when available to keep an explicit execution plan.'
      // ].join('\n');
      // const effectivePrompt = `${command}\n\n${workflowPromptSuffix}`;
      const imageResult = await handleGeminiImages(command, images, workingDir);
      tempImagePaths = imageResult.tempImagePaths;
      tempDir = imageResult.tempDir;
      const effectivePrompt = `${imageResult.modifiedCommand}`;
      promptText = effectivePrompt;
      args.push('--prompt', effectivePrompt);

      if (model && !AGY_MODEL.test(model)) {
        args.push('--model', model);
      }

      // Keep Gemini CLI in yolo mode internally and enforce policy in our own approval hook.
      // In non-interactive server sessions, Gemini's own policy prompts can deny tools unexpectedly.
      args.push('--approval-mode', 'yolo');

      const includeDirectories = [
        path.join(process.cwd(), 'skills'),
        path.join(workingDir, '.agents', 'skills'),
        path.join(workingDir, '.claude', 'skills'),
        path.join(workingDir, '.gemini', 'skills')
      ];
      for (const includeDir of includeDirectories) {
        try {
          await fs.access(includeDir);
          args.push('--include-directories', includeDir);
        } catch {
          // Optional include dir, skip if absent.
        }
      }

      // Request streaming JSON output
      args.push('--output-format', 'stream-json');
    }
    
    // Antigravity CLI (agy) replaced Gemini CLI for individual Google accounts in
    // June 2026. Same session flow, its own flags: print mode, stream-json,
    // auto-approval (tool policy stays in HydroClaw's hook), and no turn limit.
    // agy takes slugs (model plus effort, e.g. gemini-3.8-flash-low; `agy models`);
    // resolveAgyModel keeps the run on a Gemini model whatever id was chosen.
    const agyModel = backend === 'agy' ? await resolveAgyModel(model) : null;
    if (backend === 'agy') {
      args.length = 0;
      args.push('--model', agyModel);
      // In a study each request starts a new agy conversation with a handoff
      // (utils/freshTurns.js); HydroClaw's session id and transcript stay.
      const fresh = await freshStudyTurn(workingDir, sessionId);
      if (sessionId && !sessionId.startsWith('new-session-') && !fresh) args.push('--conversation', sessionId);
      const agyPrompt = fresh && promptText ? withHandoff(promptText, await lastTranscriptReply(sessionId)) : promptText;
      if (agyPrompt) args.push('-p', agyPrompt);
      args.push('--output-format', 'stream-json', '--dangerously-skip-permissions', '--print-timeout', '0s');
    }
    const geminiCommand = backend === 'agy' ? agyCommand() : (process.env.GEMINI_CLI_PATH || 'gemini');

    const cleanEnv = { ...process.env };
    // Non-interactive JSON streaming: avoid terminal renderer hard-wrap artifacts.
    cleanEnv.TERM = 'dumb';
    cleanEnv.COLUMNS = '1000';
    cleanEnv.LINES = '200';
    delete cleanEnv.TERM_PROGRAM;
    delete cleanEnv.TERM_PROGRAM_VERSION;
    delete cleanEnv.ITERM_SESSION_ID;
    // Context compression: Antigravity's and Gemini CLI's model requests go through the local Headroom proxy.
    Object.assign(cleanEnv, backend === 'agy' ? await agyHeadroomEnv(cleanEnv, workingDir) : await geminiCliHeadroomEnv(cleanEnv, workingDir));
    const turnGuard = await startTurnGuard(workingDir).catch(() => null);
    const turnWatch = startTurnWatch();
    const watchNames = new Map();
    
    const escapedArgs = args.map(a => a.includes(' ') ? `"${a.replace(/"/g, '\\"')}"` : a);
    console.log(`[Gemini] Spawning (YOLO-Control): ${geminiCommand} ${escapedArgs.join(' ')}`);
    console.log(`[Gemini] Working directory: ${workingDir}`);
    
    let geminiProcess;
    try {
      geminiProcess = spawnFunction(geminiCommand, args, {
        cwd: workingDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: cleanEnv,
        detached: process.platform !== 'win32'
      });
    } catch (spawnError) {
      console.error('[Gemini] Spawn call failed:', spawnError);
      ws.send({ type: 'gemini-error', error: `Failed to start Gemini CLI: ${spawnError.message}`, sessionId: capturedSessionId || sessionId || null });
      reject(spawnError);
      return;
    }

    if (!geminiProcess || !geminiProcess.pid) {
      console.error('[Gemini] Process failed to spawn (no PID)');
      ws.send({ type: 'gemini-error', error: 'Failed to start Gemini CLI process', sessionId: capturedSessionId || sessionId || null });
      reject(new Error('Failed to start Gemini CLI process'));
      return;
    }
    
    console.log(`[Gemini] Process spawned with PID: ${geminiProcess.pid}`);
    
    const initialKey = capturedSessionId || `temp-${Date.now()}`;
    
    const statusHeartbeat = setInterval(() => {
      ws.send({
        type: 'gemini-status',
        data: { status: 'Working...', can_interrupt: true, tokens: agyState.tokens },
        sessionId: capturedSessionId || sessionId || null
      });
    }, 2000);

    const sessionData = {
      process: geminiProcess,
      heartbeat: statusHeartbeat,
      sessionId: capturedSessionId,
      options,
      sessionAllowedTools,
      sessionDisallowedTools
    };

    activeGeminiSessions.set(initialKey, sessionData);

    ws.send({
      type: 'gemini-status',
      data: { status: 'Working...', can_interrupt: true },
      sessionId: capturedSessionId || sessionId || null
    });

    const sendLifecycleStart = (id) => {
      if (!messageStartedSent) {
        messageStartedSent = true;
        ws.send({
          type: 'gemini-response',
          data: {
            type: 'message_start',
            message: { id: `msg_gemini_${Date.now()}`, role: 'assistant', content: [], model: model || 'gemini' }
          },
          sessionId: id || capturedSessionId || sessionId || null
        });
      }
    };

    const sendContentBlockStart = (id, type = 'text', index = 0) => {
      if (type === 'text' && contentBlockStarted) return;
      if (type === 'text') contentBlockStarted = true;
      currentBlockIndex = index;
      ws.send({
        type: 'gemini-response',
        data: {
          type: 'content_block_start',
          index: index,
          content_block: type === 'text' ? { type: 'text', text: '' } : { type: 'tool_use', id: `tool_${Date.now()}`, name: '', input: {} }
        },
        sessionId: id || capturedSessionId || sessionId || null
      });
    };

    const sendContentBlockStop = (index) => {
      ws.send({
        type: 'gemini-response',
        data: {
          type: 'content_block_stop',
          index: index !== undefined ? index : currentBlockIndex
        },
        sessionId: capturedSessionId || sessionId || null
      });
    };

    const sendGeminiError = (error, details = undefined) => {
      const summary = String(error || '').trim();
      if (!summary || summary === lastSentGeminiErrorSummary) {
        return;
      }
      lastSentGeminiErrorSummary = summary;
      ws.send({
        type: 'gemini-error',
        error: summary,
        ...(typeof details === 'string' && details.trim() ? { details } : {}),
        sessionId: capturedSessionId || sessionId || null
      });
    };

    const handleToolApproval = async (toolName, input, allowedTools = [], disallowedTools = []) => {
      // Internal bypass if UI mode is actually bypass
      if (permissionMode === 'bypassPermissions' || toolsSettings?.skipPermissions === true) return true;

      const isDisallowed = disallowedTools.some(entry => matchesToolPermission(entry, toolName, input));
      if (isDisallowed) return false;

      if (HYDROCLAW_TOOLS.has(String(toolName || ''))) return true;
      if (toolName === 'read_file' && isHydroclawToolDescription(input?.file_path || input?.path)) return true;
      if (listsHydroclawTools(String(toolName || ''), input)) return true;
      if (toolName === 'read_file' && isAgyStepOutput(input?.file_path || input?.path)) return true;
      if (READ_ONLY_TOOLS.has(String(toolName || '')) && readsInside(workingDir, input || {})) return true;

      if (permissionMode === 'plan') {
        const allowedInPlan = ensurePlanModeAllowedTools(allowedTools);
        return allowedInPlan.some(entry => matchesToolPermission(entry, toolName, input));
      }

      // Auto Edit Mode: Automatically approve editing tools
      if (permissionMode === 'acceptEdits') {
        const editTools = ['write_file', 'replace', 'insert_content', 'undo'];
        if (editTools.includes(toolName)) {
          console.log(`[Gemini] Auto-approving edit tool: ${toolName}`);
          return true;
        }
      }

      const isAllowed = allowedTools.some(entry => matchesToolPermission(entry, toolName, input));
      if (isAllowed) return true;

      const requestId = createRequestId();
      ws.send({
        type: 'claude-permission-request',
        requestId,
        toolName,
        input,
        sessionId: capturedSessionId || sessionId || null
      });

      const requiresInteraction = GEMINI_INTERACTIVE_TOOLS.has(String(toolName || ''));
      const decision = await waitForToolApproval(requestId, {
        timeoutMs: requiresInteraction ? 0 : undefined,
        onCancel: (reason) => {
          ws.send({
            type: 'claude-permission-cancelled',
            requestId,
            reason,
            sessionId: capturedSessionId || sessionId || null
          });
        }
      });
      if (!decision || decision.cancelled || !decision.allow) return false;

      if (decision.rememberEntry && typeof decision.rememberEntry === 'string') {
        if (!allowedTools.includes(decision.rememberEntry)) allowedTools.push(decision.rememberEntry);
        const idx = disallowedTools.indexOf(decision.rememberEntry);
        if (idx !== -1) disallowedTools.splice(idx, 1);
      }
      return true;
    };
    
    let processingQueue = Promise.resolve();
    let leftOver = '';
    let hasParsedStructuredOutput = false;
    const toolCallContext = new Map();

    const appendToSessionFile = async (sid, entry) => {
      const targetSid = capturedSessionId || sid || sessionId;
      if (!targetSid || targetSid.startsWith('temp-')) return;
      
      // If it's still a new-session placeholder, we can't save yet, but we'll try again later
      // or we just rely on the fact that capturedSessionId will be set very quickly.
      if (targetSid.startsWith('new-session-')) {
        // console.log('[Gemini] Postponing save, still have new-session ID');
        return;
      }
      
      const geminiSessionsDir = path.join(os.homedir(), '.gemini', 'sessions');
      const sessionFile = path.join(geminiSessionsDir, `${targetSid}.jsonl`);
      try {
        await fs.mkdir(geminiSessionsDir, { recursive: true });
        const data = JSON.stringify({ ...entry, timestamp: new Date().toISOString() }) + '\n';
        await fs.appendFile(sessionFile, data, 'utf8');
        console.log(`[Gemini] Saved ${entry.role || entry.type} to ${targetSid}`);
      } catch (error) {
        console.error(`[Gemini] Failed to append to session file: ${error.message}`);
      }
    };

    const processLine = async (line) => {
      if (!line.trim()) return;
      if (policyViolationTriggered) return;
      try {
        const parsed = JSON.parse(line);
        hasParsedStructuredOutput = true;
        // Antigravity events become Gemini CLI events, so one handler serves both.
        const agyResponses = backend === 'agy' ? agyEvents(parsed, agyState) : [parsed];
        // Mid-turn budget stop (Antigravity reports usage per step; the Gemini CLI only at the end).
        const budgetStop = backend === 'agy' ? turnGuard?.over(agyState.usage) : null;
        if (budgetStop) {
          ws.send({ type: 'gemini-error', error: budgetStop, sessionId: capturedSessionId || sessionId || null });
          killTree(geminiProcess, 'SIGTERM');
        }
        // Stops the turn when it loops instead of working (utils/turnWatch.js).
        if (turnWatch && !budgetStop) {
          let loopStop = null;
          for (const r of agyResponses) {
            if (['tool_use', 'tool_call', 'call'].includes(r.type)) {
              const n = r.name || r.tool_name;
              if (r.id) watchNames.set(r.id, n);
              loopStop ||= turnWatch.call(n, r.parameters || r.input || r.arguments);
            } else if (r.type === 'tool_result') {
              const raw = r.output !== undefined ? r.output : r.content;
              loopStop ||= turnWatch.result(watchNames.get(r.id || r.tool_use_id) || '', typeof raw === 'string' ? raw : JSON.stringify(raw ?? ''), Boolean(r.is_error || r.error));
            }
          }
          if (loopStop) {
            ws.send({ type: 'gemini-error', error: loopStop, sessionId: capturedSessionId || sessionId || null });
            killTree(geminiProcess, 'SIGTERM');
          }
        }
        for (const response of agyResponses) {
          switch (response.type) {
            case 'init':
            case 'session':
              const sid = response.session_id || response.id;
              if (sid && (!capturedSessionId || capturedSessionId.startsWith('new-session-') || capturedSessionId.startsWith('temp-'))) {
                const oldKey = capturedSessionId || initialKey;
                capturedSessionId = sid;
              
                // Persist metadata to filesystem so HydroClaw can discover it on refresh
                await syncSessionMetadata(capturedSessionId, workingDir);
              
                // NEW: If we have an initial command, save it now that we have a real SID
                if (cleanedInitialUserCommand) {
                  await appendToSessionFile(capturedSessionId, {
                    role: 'user',
                    content: cleanedInitialUserCommand,
                    type: 'message'
                  });
                  initialUserCommandSaved = true;
                }

                if (oldKey !== capturedSessionId) {
                  const sessionData = activeGeminiSessions.get(oldKey);
                  if (sessionData) {
                    activeGeminiSessions.delete(oldKey);
                    sessionData.sessionId = capturedSessionId;
                    activeGeminiSessions.set(capturedSessionId, sessionData);
                  }
                }
                if (ws.setSessionId && typeof ws.setSessionId === 'function') ws.setSessionId(capturedSessionId);
                if (!sessionCreatedSent) {
                  sessionCreatedSent = true;
                  ws.send({ type: 'session-created', sessionId: capturedSessionId, provider: 'gemini', mode: sessionMode || 'research' });
                }
              }
              break;
            
            case 'message':
              if (response.role && response.content) {
                const contentText = typeof response.content === 'string'
                  ? response.content
                  : Array.isArray(response.content)
                    ? response.content.map((part) => part?.text || (typeof part === 'string' ? part : '')).join('')
                    : '';

                if (response.role === 'assistant' && contentText) {
                  sendLifecycleStart();
                  sendContentBlockStart(null, 'text', 0);
                  messageBuffer += contentText;
                  ws.send({
                    type: 'gemini-response',
                    data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: contentText } },
                    sessionId: capturedSessionId || sessionId || null
                  });
                } else {
                  const sanitizedContent = response.role === 'user'
                    ? sanitizePersistedGeminiContent(response.content)
                    : response.content;
                  const sanitizedContentText = typeof sanitizedContent === 'string'
                    ? sanitizedContent
                    : Array.isArray(sanitizedContent)
                      ? sanitizedContent.map((part) => part?.text || (typeof part === 'string' ? part : '')).join('')
                      : '';
                  if (
                    response.role === 'user' &&
                    initialUserCommandSaved &&
                    cleanedInitialUserCommand &&
                    typeof sanitizedContentText === 'string' &&
                    sanitizedContentText.trim() === cleanedInitialUserCommand.trim()
                  ) {
                    break;
                  }
                  await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
                    role: response.role,
                    content: sanitizedContent,
                    type: 'message'
                  });
                }
              }
              break;

            case 'content':
            case 'chunk':
              const text = response.text || response.content || response.delta;
              if (text && response.role !== 'user') {
                sendLifecycleStart();
                sendContentBlockStart(null, 'text', 0);
                messageBuffer += text;
                ws.send({
                  type: 'gemini-response',
                  data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text } },
                  sessionId: capturedSessionId || sessionId || null
                });
              }
              break;
            
            case 'tool_use':
            case 'tool_call':
            case 'call':
              sendLifecycleStart();
              const toolIndex = 1; 
              const rawToolName = response.name || response.tool_name;
              const toolName = normalizeGeminiToolName(rawToolName);
              const originalToolInput = response.parameters || response.input || response.arguments;
              const toolInput = normalizeGeminiToolInput(rawToolName, originalToolInput);
              const toolCallId = response.id || `tool_${Date.now()}`;
              const parentToolUseId = response.parent_tool_use_id || response.parentToolUseId || null;
              const rawNameNormalized = String(rawToolName || '').trim();
              const policyTargetName = rawToolName || toolName;

              if (
                rawNameNormalized.toLowerCase() === 'write_todos' ||
                rawNameNormalized.toLowerCase() === 'todo_write' ||
                String(toolName || '').toLowerCase() === 'todowrite'
              ) {
                hasNativeTodoWrite = true;
              }

              if (requireWriteTodos && !hasNativeTodoWrite && !isAllowedBeforeTodos(rawToolName)) {
                policyViolationTriggered = true;
                sendGeminiError('Policy violation: multi-step tasks must call write_todos before executing other tools.');
                geminiProcess.kill('SIGKILL');
                break;
              }

              if (permissionMode === 'plan' && GEMINI_PLAN_BLOCKED_TOOLS.has(policyTargetName)) {
                policyViolationTriggered = true;
                sendGeminiError(`Tool execution denied by plan policy: ${policyTargetName}`);
                geminiProcess.kill('SIGKILL');
                break;
              }
              toolCallContext.set(toolCallId, {
                rawToolName,
                normalizedToolName: toolName,
                toolInput,
                parentToolUseId
              });

              await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
                type: 'tool_use',
                toolName,
                rawToolName,
                toolInput,
                toolCallId,
                parentToolUseId
              });

              ws.send({
                type: 'gemini-response',
                data: {
                  role: 'assistant',
                  ...(parentToolUseId ? { parentToolUseId } : {}),
                  content: [
                    {
                      type: 'tool_use',
                      id: toolCallId,
                      name: toolName,
                      input: toolInput
                    }
                  ]
                },
                sessionId: capturedSessionId || sessionId || null
              });

              // Compatibility shim: when Gemini manages todo list via markdown file writes
              // rather than write_todos tool, synthesize TodoWrite card for UI parity.
              if ((rawToolName === 'write_file' || rawToolName === 'replace') && typeof toolInput?.file_path === 'string' && /(?:^|\/)\.pipeline\/tasks\/todos\.md$/.test(toolInput.file_path)) {
                const todos = parseTodosFromMarkdown(String(toolInput?.content || toolInput?.new_string || ''));
                if (todos.length > 0) {
                  const syntheticId = `todo_${Date.now()}`;
                  ws.send({
                    type: 'gemini-response',
                    data: {
                      role: 'assistant',
                      ...(parentToolUseId ? { parentToolUseId } : {}),
                      content: [{ type: 'tool_use', id: syntheticId, name: 'TodoWrite', input: { todos } }]
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                  ws.send({
                    type: 'gemini-response',
                    data: {
                      role: 'user',
                      content: [{ type: 'tool_result', tool_use_id: syntheticId, content: 'Todo list updated', is_error: false }]
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                }
              }

              if (rawToolName === 'run_shell_command') {
                const todos = extractTodosFromShellCommand(String(toolInput?.command || toolInput?.cmd || ''));
                if (todos.length > 0) {
                  const syntheticId = `todo_${Date.now()}`;
                  ws.send({
                    type: 'gemini-response',
                    data: {
                      role: 'assistant',
                      ...(parentToolUseId ? { parentToolUseId } : {}),
                      content: [{ type: 'tool_use', id: syntheticId, name: 'TodoWrite', input: { todos } }]
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                  ws.send({
                    type: 'gemini-response',
                    data: {
                      role: 'user',
                      content: [{ type: 'tool_result', tool_use_id: syntheticId, content: 'Todo list updated', is_error: false }]
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                }
              }
            
              ws.send({
                type: 'gemini-response',
                data: {
                  type: 'content_block_start',
                  index: toolIndex,
                  content_block: { id: toolCallId, name: toolName, input: toolInput }
                },
                sessionId: capturedSessionId || sessionId || null
              });
              currentBlockIndex = toolIndex;

              const currentSessionData = activeGeminiSessions.get(capturedSessionId || initialKey);
              const approved = await handleToolApproval(
                rawToolName || toolName, 
                toolInput, 
                currentSessionData?.sessionAllowedTools || sessionAllowedTools,
                currentSessionData?.sessionDisallowedTools || sessionDisallowedTools
              );
            
              if (!approved) {
                ws.send({
                  type: 'gemini-error',
                  error: `Tool '${toolName}' was denied by user. Aborting session for safety.`,
                  sessionId: capturedSessionId || sessionId || null
                });
                geminiProcess.kill('SIGKILL');
              }
              break;

            case 'tool_result':
              if (response.output || response.content) {
                const rawResult = response.output !== undefined ? response.output : response.content;
                const baseOutputText = typeof rawResult === 'string' ? rawResult : JSON.stringify(rawResult, null, 2);
                const resultToolCallId = response.id || response.tool_use_id;
                const ctx = resultToolCallId ? toolCallContext.get(resultToolCallId) : null;
                const isError = Boolean(response.is_error || response.error);
                const outputText = await enrichListDirectoryResult(ctx, baseOutputText, workingDir);
              
                await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
                  type: 'tool_result',
                  output: outputText,
                  toolCallId: resultToolCallId,
                  parentToolUseId: ctx?.parentToolUseId || null,
                  isError
                });

                if (resultToolCallId) {
                  ws.send({
                    type: 'gemini-response',
                    data: {
                      role: 'user',
                      ...(ctx?.parentToolUseId ? { parentToolUseId: ctx.parentToolUseId } : {}),
                      content: [
                        {
                          type: 'tool_result',
                          tool_use_id: resultToolCallId,
                          content: outputText,
                          is_error: isError
                        }
                      ]
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                }

                if (resultToolCallId) {
                  toolCallContext.delete(resultToolCallId);
                }
              }
              sendContentBlockStop(1);
              currentBlockIndex = 0;
              break;

            case 'result':
              if (messageBuffer && (capturedSessionId || sessionId)) {
                await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
                  role: 'assistant',
                  content: messageBuffer,
                  type: 'message'
                });
                messageBuffer = '';
              }
              break;
            case 'status':
              if (response.stats || response.status === 'completed') {
                if (response.stats) {
                  await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
                    type: 'status',
                    stats: response.stats
                  });
                }
                if (response.stats) {
                  agyState.recorded = true;
                  recordUsage(workingDir, { provider: 'gemini', model: backend === 'agy' ? agyModel : model, input: response.stats.input_tokens, output: response.stats.output_tokens, cacheRead: response.stats.cache_read_input_tokens, cacheCreation: response.stats.cache_creation_input_tokens });
                  ws.send({
                    type: 'token-budget',
                    data: {
                      used: response.stats.total_tokens || response.stats.input_tokens + response.stats.output_tokens,
                      total: GEMINI_DEFAULT_CONTEXT_WINDOW,
                      breakdown: {
                        input: response.stats.input_tokens || 0,
                        output: response.stats.output_tokens || 0,
                        cacheCreation: response.stats.cache_creation_input_tokens || 0,
                        cacheRead: response.stats.cache_read_input_tokens || 0
                      }
                    },
                    sessionId: capturedSessionId || sessionId || null
                  });
                }
                sendContentBlockStop();
                ws.send({ type: 'gemini-response', data: { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, sessionId: capturedSessionId || sessionId || null });
                ws.send({ type: 'gemini-response', data: { type: 'message_stop' }, sessionId: capturedSessionId || sessionId || null });
              }
              break;

            case 'error':
              sendGeminiError(response.message);
              break;
          }
        }
      } catch (parseError) {
        // Gemini stream-json should be JSONL. Ignore non-JSON diagnostics to avoid
        // polluting assistant markdown with hard-wrapped or noisy lines.
        if (!hasParsedStructuredOutput && line.trim()) {
          console.log(`[Gemini] Ignoring non-JSON stdout line before structured stream: ${line}`);
        }
      }
    };

    geminiProcess.stdout.on('data', (data) => {
      const rawOutput = leftOver + data.toString();
      const lines = rawOutput.split('\n');
      leftOver = lines.pop() || '';
      for (const line of lines) {
        processingQueue = processingQueue.then(() => processLine(line));
      }
    });
    
    geminiProcess.stderr.on('data', (data) => {
      const errorOutput = data.toString();
      if (policyViolationTriggered && /Policy violation: multi-step tasks must call write_todos/i.test(errorOutput)) {
        return;
      }
      if (/error|exception|fail|invalid|denied/i.test(errorOutput) && !/cached credentials/i.test(errorOutput)) {
        console.error(`[Gemini STDERR] ${errorOutput}`);
        const parsed = summarizeGeminiErrorOutput(errorOutput, model);
        sendGeminiError(parsed.summary, parsed.details);
      }
    });
    
    geminiProcess.on('close', async (code) => {
      await processingQueue;
      if (messageBuffer && (capturedSessionId || sessionId || initialKey)) {
        await appendToSessionFile(capturedSessionId || sessionId || initialKey, {
          role: 'assistant',
          content: messageBuffer,
          type: 'message'
        });
        messageBuffer = '';
      }
      // A turn cut short has no result event: its steps' counts by kind (cache reads weigh 0.1), else their total.
      if (!agyState.recorded && agyState.tokens) {
        const k = agyState.usage;
        const byKind = k.input + k.cacheRead + k.output > 0;
        await recordUsage(workingDir, { provider: 'gemini', model: agyModel || model, ...(byKind ? { input: k.input, cacheRead: k.cacheRead, output: k.output } : { input: agyState.tokens }), partial: true });
      }
      const finalSessionId = capturedSessionId || sessionId || initialKey;
      const sessionData = activeGeminiSessions.get(finalSessionId);
      if (sessionData?.heartbeat) clearInterval(sessionData.heartbeat);
      activeGeminiSessions.delete(finalSessionId);
      await cleanupGeminiTempFiles(tempImagePaths, tempDir);
      ws.send({ type: 'gemini-complete', sessionId: finalSessionId, exitCode: code, isNewSession: (!sessionId || sessionId.startsWith('new-session-')) && !!command });
      if (policyViolationTriggered || code === 0 || code === null) resolve();
      else reject(new Error(`Gemini CLI exited with code ${code}`));
    });
    
    geminiProcess.on('error', (error) => {
      console.error('[Gemini] Process error:', error);
      const finalSessionId = capturedSessionId || sessionId || initialKey;
      const sessionData = activeGeminiSessions.get(finalSessionId);
      if (sessionData && sessionData.heartbeat) clearInterval(sessionData.heartbeat);
      activeGeminiSessions.delete(finalSessionId);
      cleanupGeminiTempFiles(tempImagePaths, tempDir).catch(() => {});
      sendGeminiError(error.message);
      reject(error);
    });
    geminiProcess.stdin.end();
  });
}

// Stop a CLI and everything it started. On Windows kill() ends only the
// process itself, leaving agy's MCP servers and commands (or node under
// gemini.cmd) running; taskkill /T /F ends the whole tree.
function killTree(proc, signal) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => proc.kill());
    } catch {
      proc.kill();
    }
    return;
  }
  try { process.kill(-proc.pid, signal); } catch { proc.kill(signal); }
}

export function abortGeminiSession(sessionId) {
  console.log(`[Gemini] Stop requested for ${sessionId}; active runs: ${[...activeGeminiSessions.keys()].join(', ') || 'none'}`);
  let sessionData = activeGeminiSessions.get(sessionId);
  let targetId = sessionId;
  if (!sessionData) {
    const activeIds = Array.from(activeGeminiSessions.keys());
    if (activeIds.length === 1) {
      targetId = activeIds[0];
      sessionData = activeGeminiSessions.get(targetId);
    }
  }
  if (sessionData?.process) {
    try {
      if (sessionData.heartbeat) { clearInterval(sessionData.heartbeat); sessionData.heartbeat = null; }
      const proc = sessionData.process;
      killTree(proc, 'SIGINT');
      setTimeout(() => {
        if (activeGeminiSessions.has(targetId)) {
          killTree(proc, 'SIGKILL');
          activeGeminiSessions.delete(targetId);
        }
      }, 500);
      return true;
    } catch (err) {
      activeGeminiSessions.delete(targetId);
      return false;
    }
  }
  return false;
}

export function isGeminiSessionActive(sessionId) { return activeGeminiSessions.has(sessionId); }
export function getActiveGeminiSessions() { return Array.from(activeGeminiSessions.keys()); }
