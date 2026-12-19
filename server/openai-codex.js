/**
 * OpenAI Codex SDK Integration
 * =============================
 *
 * This module provides integration with the OpenAI Codex SDK for non-interactive
 * chat sessions. It mirrors the pattern used in claude-sdk.js for consistency.
 *
 * ## Usage
 *
 * - queryCodex(command, options, ws) - Execute a prompt with streaming via WebSocket
 * - abortCodexSession(sessionId) - Cancel an active session
 * - isCodexSessionActive(sessionId) - Check if a session is running
 * - getActiveCodexSessions() - List all active sessions
 */

import { Codex } from '@openai/codex-sdk';
import { CODEX_MODELS } from '../shared/modelConstants.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { recordUsage, startTurnGuard } from './utils/usage.js';
import { startTurnWatch } from './utils/turnWatch.js';
import { freshStudyTurn, withHandoff, linkThread } from './utils/freshTurns.js';
import { codexHeadroomConfig } from './utils/headroom.js';

const version = (v) => String(v || '').match(/\d+/g)?.slice(0, 3).map(Number) || [0, 0, 0];
const newer = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
const readVersion = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).version; } catch { return null; } };

/**
 * The installed Codex CLI binary when it is newer than the one bundled with
 * @openai/codex-sdk (CODEX_PATH wins), else null to keep the bundled one.
 */
let installedCodex;
export function installedCodexBinary() {
  if (installedCodex !== undefined) return installedCodex;
  installedCodex = null;
  if (process.env.CODEX_PATH && fs.existsSync(process.env.CODEX_PATH)) return (installedCodex = process.env.CODEX_PATH);
  const bundled = version(readVersion(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '@openai', 'codex-sdk', 'package.json')));
  const roots = [process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules'), '/usr/local/lib/node_modules', '/opt/homebrew/lib/node_modules', path.join(os.homedir(), '.npm-global', 'lib', 'node_modules')].filter(Boolean);
  const list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  for (const root of roots) {
    const pkg = path.join(root, '@openai', 'codex');
    const v = readVersion(path.join(pkg, 'package.json'));
    if (!v || !newer(version(v), bundled)) continue;
    const scope = path.join(pkg, 'node_modules', '@openai');
    for (const platformPkg of list(scope).filter((n) => n.startsWith('codex-'))) {
      for (const triple of list(path.join(scope, platformPkg, 'vendor'))) {
        const exe = path.join(scope, platformPkg, 'vendor', triple, 'bin', process.platform === 'win32' ? 'codex.exe' : 'codex');
        if (fs.existsSync(exe)) {
          console.log(`[openai-codex] Using the installed Codex CLI ${v} (newer than the SDK's)`);
          return (installedCodex = exe);
        }
      }
    }
  }
  return installedCodex;
}

// Track active sessions
const activeCodexSessions = new Map();

// The token-usage percentage used to always divide by a flat 200000 for every
// Codex model — never actually model-aware, so it didn't even track the
// gpt-5.4-mini -> gpt-6-astra switch. The CLI itself maintains a real,
// per-model context_window (and effective_context_window_percent, the usable
// fraction after reserving room for output/system overhead) in
// ~/.codex/models_cache.json, refreshed from OpenAI automatically — read that
// instead of hardcoding a second guess. 272000 * 0.95 (this cache's current
// values for every model in CODEX_MODELS.OPTIONS, verified live) is the
// fallback for a fresh install with no cache yet.
const FALLBACK_CONTEXT_WINDOW = 272000;
const FALLBACK_EFFECTIVE_PCT = 95;
let _modelsCacheMemo = null; // { mtimeMs, byModel: Map<slug, {contextWindow, effectivePct}> }

function getModelContextBudget(modelSlug) {
  try {
    const cachePath = path.join(os.homedir(), '.codex', 'models_cache.json');
    const stat = fs.statSync(cachePath);
    if (!_modelsCacheMemo || _modelsCacheMemo.mtimeMs !== stat.mtimeMs) {
      const json = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      const byModel = new Map((json.models || []).map(m => [m.slug, {
        contextWindow: m.context_window,
        effectivePct: m.effective_context_window_percent,
      }]));
      _modelsCacheMemo = { mtimeMs: stat.mtimeMs, byModel };
    }
    const entry = _modelsCacheMemo.byModel.get(modelSlug);
    if (entry?.contextWindow) {
      const pct = entry.effectivePct ?? FALLBACK_EFFECTIVE_PCT;
      return Math.round(entry.contextWindow * (pct / 100));
    }
  } catch {
    // Cache file missing/unreadable (e.g. fresh install, CLI never run yet) — use the fallback below.
  }
  return Math.round(FALLBACK_CONTEXT_WINDOW * (FALLBACK_EFFECTIVE_PCT / 100));
}

// OpenAI has already fully retired one entire model generation out from under
// this app mid-session (every gpt-5.4-and-earlier model started returning
// "not supported when using Codex with a ChatGPT account" the same day —
// verified via the CLI's own live models_cache.json, not just this app
// guessing). So this can't hardcode a single "safe" model name and trust it
// to stay valid — it checks against the *current* CODEX_MODELS.OPTIONS list
// (shared/modelConstants.js, updated 2026-09-10 to the real post-retirement
// roster) and routes anything else to CODEX_MODELS.DEFAULT. Still only
// applies under ChatGPT-account auth (no OPENAI_API_KEY) — an API-key
// install may have access to models this account doesn't.
const CODEX_CHATGPT_AUTH_ALLOWED_MODELS = new Set(CODEX_MODELS.OPTIONS.map(o => o.value));

function resolveCodexModel(requestedModel, hasApiKey) {
  if (hasApiKey) return requestedModel; // API-key auth may genuinely support more models
  // This signed-in ChatGPT account has rejected gpt-6-astra in HydroClaw's
  // Codex runtime, while gpt-5.6-terra completed the same integration audit.
  // Keep the UI's requested model intact, but route this known account/runtime
  // mismatch to the verified working model so a saved/default selection does
  // not make every Codex turn fail before it can answer.
  if (requestedModel === 'gpt-6-astra') {
    console.warn(`[openai-codex] '${requestedModel}' is unavailable for this ChatGPT-account runtime; using 'gpt-5.6-terra'.`);
    return 'gpt-5.6-terra';
  }
  if (!requestedModel || CODEX_CHATGPT_AUTH_ALLOWED_MODELS.has(requestedModel)) return requestedModel || CODEX_MODELS.DEFAULT;
  console.warn(`[openai-codex] '${requestedModel}' is not a currently-known-working model under ChatGPT-account auth — using '${CODEX_MODELS.DEFAULT}' instead.`);
  return CODEX_MODELS.DEFAULT;
}

/**
 * Check if an agent_message item contains system prompt / instruction content
 * that should be collapsed rather than displayed as a normal message.
 * @param {string} text - The message text
 * @returns {boolean}
 */
function isSystemPromptContent(text) {
  if (!text || text.length < 200) return false;
  // AGENTS.md / SKILL.md / INSTRUCTIONS headers
  if (/^#\s+(AGENTS|SKILL|INSTRUCTIONS)/m.test(text)) return true;
  // XML instruction tags
  if (text.includes('<INSTRUCTIONS>') || text.includes('</INSTRUCTIONS>')) return true;
  // "instructions for /path" pattern in a heading
  if (/^#+\s+.*instructions\s+for\s+\//im.test(text)) return true;
  // Skill content markers
  if (text.includes('Base directory for this skill:') && text.length > 500) return true;
  // Long text with numbered-list instruction patterns
  if (text.length > 2000 && /^\d+\)\s/m.test(text) && /\bskill\b/i.test(text)) return true;
  // Repeated SKILL.md file paths (skill listing content)
  const skillPathCount = (text.match(/SKILL\.md\)/g) || []).length;
  if (skillPathCount >= 3) return true;
  // "How to use skills" section
  if (text.includes('### How to use skills') || text.includes('## How to use skills')) return true;
  // Skill discovery/trigger rules pattern
  if (text.includes('Trigger rules:') && text.includes('skill') && text.length > 500) return true;
  return false;
}

/**
 * Transform Codex SDK event to WebSocket message format
 * @param {object} event - SDK event
 * @returns {object|null} - Transformed event for WebSocket, or null to skip
 */
function transformCodexEvent(event) {
  // Map SDK event types to a consistent format
  switch (event.type) {
    case 'item.started':
    case 'item.updated':
    case 'item.completed':
      const item = event.item;
      if (!item) {
        return null;
      }

      // Transform based on item type
      switch (item.type) {
        case 'agent_message': {
          const text = item.text || '';
          if (!text.trim()) return null;

          // Detect and mark system prompt content
          const isSysPrompt = isSystemPromptContent(text);
          return {
            type: 'item',
            itemType: 'agent_message',
            message: {
              role: 'assistant',
              content: text
            },
            isSystemPrompt: isSysPrompt
          };
        }

        case 'reasoning': {
          // Codex reasoning items are brief status notes with no real value to display
          // Skip them entirely to avoid "💭 Thinking..." spam in the UI
          return null;
        }

        case 'command_execution': {
          // Codex may wrap commands in JSON: {"cmd":"...", "workdir":"...", "max_output_tokens":...}
          // Extract just the command string for display
          let command = item.command || '';
          try {
            const parsed = JSON.parse(command);
            if (parsed.cmd) command = parsed.cmd;
          } catch {
            // Not JSON, use as-is
          }
          return {
            type: 'item',
            itemType: 'command_execution',
            command,
            output: item.aggregated_output || '',
            exitCode: item.exit_code,
            status: item.status
          };
        }

        case 'file_change':
          return {
            type: 'item',
            itemType: 'file_change',
            changes: item.changes,
            status: item.status
          };

        case 'mcp_tool_call':
          return {
            type: 'item',
            itemType: 'mcp_tool_call',
            server: item.server,
            tool: item.tool,
            arguments: item.arguments,
            result: item.result,
            error: item.error,
            status: item.status
          };

        case 'web_search':
          return {
            type: 'item',
            itemType: 'web_search',
            query: item.query || ''
          };

        case 'todo_list':
          return {
            type: 'item',
            itemType: 'todo_list',
            items: item.items
          };

        case 'error':
          return {
            type: 'item',
            itemType: 'error',
            message: {
              role: 'error',
              content: item.message
            }
          };

        default:
          return {
            type: 'item',
            itemType: item.type,
            item: item
          };
      }

    case 'turn.started':
      return {
        type: 'turn_started'
      };

    case 'turn.completed':
      return {
        type: 'turn_complete',
        usage: event.usage
      };

    case 'turn.failed':
      return {
        type: 'turn_failed',
        error: event.error
      };

    case 'thread.started':
      return {
        type: 'thread_started',
        threadId: event.id
      };

    case 'error':
      return {
        type: 'error',
        message: event.message
      };

    default:
      return {
        type: event.type,
        data: event
      };
  }
}

/**
 * Map permission mode to Codex SDK options
 * @param {string} permissionMode - 'default', 'acceptEdits', or 'bypassPermissions'
 * @returns {object} - { sandboxMode, approvalPolicy }
 */
function mapPermissionModeToCodexOptions(permissionMode) {
  switch (permissionMode) {
    case 'acceptEdits':
      return {
        sandboxMode: 'workspace-write',
        approvalPolicy: 'never'
      };
    case 'bypassPermissions':
      return {
        sandboxMode: 'danger-full-access',
        approvalPolicy: 'never'
      };
    case 'default':
    default:
      // 'untrusted' was removed by the Codex CLI for non-interactive `exec` runs
      // (it errors with "approval_policy = \"untrusted\" is no longer supported").
      // 'on-failure' keeps the same restrictive-by-default intent — commands run
      // in the sandbox and only surface if they fail — without requiring a prompt
      // exec mode has no way to answer.
      return {
        sandboxMode: 'workspace-write',
        approvalPolicy: 'on-failure'
      };
  }
}

/**
 * Execute a Codex query with streaming
 * @param {string} command - The prompt to send
 * @param {object} options - Options including cwd, sessionId, model, permissionMode
 * @param {WebSocket|object} ws - WebSocket connection or response writer
 */
/**
 * A Codex thread's cumulative token counts, from the last token_count event in its session log
 * (<CODEX_HOME or ~/.codex>/sessions/YYYY/MM/DD/rollout-…-<thread id>.jsonl; the last week is searched).
 * Returns { input_tokens, cached_input_tokens, output_tokens } or null.
 */
async function codexThreadTotals(threadId) {
  if (!threadId) return null;
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  for (let back = 0; back < 7; back++) {
    const d = new Date(Date.now() - back * 86400000);
    const dir = path.join(root, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    const name = (await fs.promises.readdir(dir).catch(() => [])).find((f) => f.includes(threadId) && f.endsWith('.jsonl'));
    if (!name) continue;
    const text = await fs.promises.readFile(path.join(dir, name), 'utf8');
    const i = text.lastIndexOf('"total_token_usage":');
    if (i < 0) return { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 };
    const start = text.indexOf('{', i);
    const end = text.indexOf('}', start);
    try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

export async function queryCodex(command, options = {}, ws) {
  const {
    sessionId,
    cwd,
    projectPath,
    model,
    reasoningEffort,
    permissionMode = 'default',
    sessionMode
  } = options;

  const workingDirectory = cwd || projectPath || process.cwd();
  const { sandboxMode, approvalPolicy } = mapPermissionModeToCodexOptions(permissionMode);

  let codex;
  let thread;
  let currentSessionId = sessionId;
  // Declared here (not inside `try`) so the catch/finally blocks below can
  // always see it, even if a real id is never assigned before something throws.
  let trackingKey = sessionId || `codex-pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const abortController = new AbortController();
  // Codex's own error (e.g. its usage limit) arrives as an event; the SDK then throws only
  // "exited with code 1", so the event's message is what the user is shown.
  let lastCodexError = null;
  // A turn that fails or is stopped reports no usage; its tokens are read from Codex's session log.
  let turnUsageRecorded = false;
  let usageAtStart = null;
  let codexThreadId = null;
  let modelLabel = 'codex';
  let budgetTimer = null;

  try {
    // Initialize Codex SDK — pass API key from environment so authentication works
    const apiKey = process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY;
    // Hand Codex HydroClaw's compute tools directly — the global
    // `codex mcp add` registration fails on Windows (codex is a .cmd shim).
    const { hydroclawMcpServerConfig } = await import('./mcp-registration.js');
    const { type: _stdio, ...hydroclawServer } = hydroclawMcpServerConfig().hydroclaw;
    // Non-interactive runs cannot answer approval prompts, so without this every
    // HydroClaw tool call was rejected and the agent fell back to the shell.
    // Only HydroClaw's own tools are pre-approved; shell commands keep the
    // sandbox and approval policy below.
    const codexPath = installedCodexBinary();
    codex = new Codex({
      ...(apiKey ? { apiKey } : {}),
      ...(codexPath ? { codexPathOverride: codexPath } : {}),
      // Context compression: Codex's model requests go through the local Headroom proxy when it runs.
      config: { ...(await codexHeadroomConfig(workingDirectory)), mcp_servers: { hydroclaw: { ...hydroclawServer, default_tools_approval_mode: 'approve' } } },
    });

    // Thread options with sandbox and approval settings
    const threadOptions = {
      workingDirectory,
      skipGitRepoCheck: true,
      sandboxMode,
      approvalPolicy,
      // HydroClaw's project MCP server is a stdio child that calls the local
      // HydroClaw REST API, and study fetches may need public data sources.
      // In Accept Edits mode the user has opted into automatic project work;
      // allow that sandbox network access so its MCP tools can reach the app.
      networkAccessEnabled: permissionMode === 'acceptEdits',
      model: resolveCodexModel(model, !!apiKey),
      ...(['minimal', 'low', 'medium', 'high', 'xhigh'].includes(reasoningEffort) ? { modelReasoningEffort: reasoningEffort } : {}),
    };

    // Start or resume thread. In a study each request starts a new thread with a
    // handoff (utils/freshTurns.js); the conversation keeps its id and the new
    // thread is linked to it, so the chat still shows one thread.
    const fresh = await freshStudyTurn(workingDirectory, sessionId);
    if (sessionId && !fresh) {
      thread = codex.resumeThread(sessionId, threadOptions);
    } else {
      thread = codex.startThread(threadOptions);
    }
    let prompt = command;
    if (fresh) {
      const { getCodexSessionMessages } = await import('./projects.js');
      const { messages = [] } = await getCodexSessionMessages(sessionId);
      const last = [...messages].reverse().find((m) => m.type === 'assistant' && m.message?.content);
      prompt = withHandoff(command, last?.message?.content || '');
    }

    // resumeThread() knows its id synchronously (it's whatever you passed in),
    // but startThread()'s `thread.id` is genuinely null until the stream's
    // first `thread.started` event arrives (see node_modules/@openai/codex-sdk
    // dist/index.js: `_id` defaults to null and is only set from that event).
    // The previous code read `thread.id` right here — always null for a new
    // thread — and papered over it with a fabricated `codex-${Date.now()}` id
    // that isn't a real Codex thread. Reporting that fake id as this
    // session's `session-created` broke session continuity end-to-end: the
    // frontend couldn't resolve it against any real on-disk session, so it
    // silently fell back to "no session selected," which made the *next*
    // message look like a fresh start too — a brand-new real Codex thread on
    // every single turn. Track this call under a private placeholder key
    // until the real id is known, and only tell the client about a real one.
    currentSessionId = thread.id || sessionId || null;
    // trackingKey was pre-seeded above the try block; if this call turned out
    // to be a resume (real id known immediately), use that id as the key too.
    if (currentSessionId) trackingKey = currentSessionId;

    // Track the session
    activeCodexSessions.set(trackingKey, {
      thread,
      codex,
      status: 'running',
      abortController,
      startedAt: new Date().toISOString()
    });

    if (currentSessionId) {
      // Resuming — the id was already real and known.
      sendMessage(ws, {
        type: 'session-created',
        sessionId: currentSessionId,
        provider: 'codex',
        mode: sessionMode || 'research'
      });
    }

    codexThreadId = thread.id || null;
    modelLabel = threadOptions.model || modelLabel;
    usageAtStart = codexThreadId ? await codexThreadTotals(codexThreadId) : null;

    // Mid-turn budget stop: the SDK reports usage only when a turn ends, so the turn's running
    // totals are read from Codex's session log every 15 s.
    const guard = await startTurnGuard(workingDirectory);
    if (guard) {
      budgetTimer = setInterval(async () => {
        const now = codexThreadId ? await codexThreadTotals(codexThreadId).catch(() => null) : null;
        if (!now) return;
        const d = (k) => Math.max(0, (now[k] || 0) - (usageAtStart?.[k] || 0));
        const cached = d('cached_input_tokens');
        const stop = guard.over({ input: Math.max(0, d('input_tokens') - cached), output: d('output_tokens'), cacheRead: cached });
        if (!stop) return;
        clearInterval(budgetTimer);
        sendMessage(ws, { type: 'codex-error', error: stop, sessionId: currentSessionId });
        try { abortController.abort(); } catch { /* already ended */ }
      }, 15000);
      budgetTimer.unref?.();
    }

    // Execute with streaming
    const streamedTurn = await thread.runStreamed(prompt, {
      signal: abortController.signal
    });

    // Track items we've already sent to avoid duplicates
    const sentItems = new Map(); // itemId -> lifecycle stage
    // Stops the turn when it loops instead of working (utils/turnWatch.js).
    const watch = startTurnWatch();

    for await (const event of streamedTurn.events) {
      if (event.type === 'thread.started') codexThreadId = event.thread_id || thread.id || codexThreadId;
      if (event.type === 'error' && event.message) lastCodexError = event.message;
      if (event.type === 'turn.failed' && event.error?.message) lastCodexError = event.error.message;
      if (watch && event.type === 'item.completed' && event.item) {
        const it = event.item;
        let stop = null;
        if (it.type === 'mcp_tool_call') {
          stop = watch.call(it.tool, it.arguments)
            || watch.result(it.tool, it.error?.message || JSON.stringify(it.result?.content ?? ''), !!it.error || it.status === 'failed');
        } else if (it.type === 'command_execution') {
          stop = watch.call('shell', it.command) || watch.result('shell', it.aggregated_output || '', typeof it.exit_code === 'number' && it.exit_code !== 0);
        } else if (it.type === 'file_change') {
          stop = watch.call('apply_patch', it.changes);
        }
        if (stop) {
          sendMessage(ws, { type: 'codex-error', error: stop, sessionId: currentSessionId });
          try { abortController.abort(); } catch { /* already ended */ }
        }
      }
      // A brand-new thread's real id only becomes known once this event
      // arrives — re-key the tracking Map to it and tell the client now,
      // instead of the fabricated placeholder from before.
      if (event.type === 'thread.started' && fresh) {
        await linkThread(sessionId, event.thread_id || thread.id);
        continue;
      }
      if (event.type === 'thread.started' && !currentSessionId) {
        currentSessionId = event.thread_id || thread.id || null;
        if (currentSessionId) {
          const pending = activeCodexSessions.get(trackingKey);
          if (pending) {
            activeCodexSessions.delete(trackingKey);
            activeCodexSessions.set(currentSessionId, pending);
          }
          sendMessage(ws, {
            type: 'session-created',
            sessionId: currentSessionId,
            provider: 'codex',
            mode: sessionMode || 'research'
          });
        }
        continue;
      }

      // Check if session was aborted
      const session = activeCodexSessions.get(currentSessionId || trackingKey);
      if (!session || session.status === 'aborted') {
        break;
      }

      const itemType = event.item?.type || 'unknown';
      const itemId = event.item?.id || null;

      // Debug logging (preview only)
      if (event.item) {
        const preview = event.item.text ? event.item.text.substring(0, 80) : (event.item.command || '');
        console.log(`[Codex] ${event.type} | ${itemType} | id=${itemId} | preview="${preview}"`);
      } else {
        console.log(`[Codex] ${event.type}`);
      }

      // Event filtering:
      // - item.updated for agent_message: forward as streaming chunk so text appears incrementally
      // - item.updated for other types: skip (noise)
      // - item.started: forward tool-type items immediately so they appear in UI
      // - item.completed: always forward (final state with results)
      if (event.type === 'item.updated') {
        // Stream agent_message text as it arrives so the user sees output while Codex generates
        if (itemType === 'agent_message' && event.item?.text?.trim()) {
          sendMessage(ws, {
            type: 'codex-response',
            data: {
              type: 'item',
              itemType: 'agent_message',
              streaming: true,
              message: { role: 'assistant', content: event.item.text },
              isSystemPrompt: false
            },
            itemId,
            lifecycle: 'streaming',
            sessionId: currentSessionId
          });
        }
        continue;
      }

      if (event.type === 'item.started') {
        const toolTypes = new Set(['command_execution', 'file_change', 'mcp_tool_call', 'web_search']);
        if (!toolTypes.has(itemType)) {
          continue;
        }
        if (itemId) sentItems.set(itemId, 'started');
      }

      if (event.type === 'item.completed' && itemId) {
        sentItems.set(itemId, 'completed');
      }

      const transformed = transformCodexEvent(event);

      // Skip null transforms (empty reasoning, etc.)
      if (!transformed) {
        console.log(`[Codex] Skipped null transform for ${event.type} | ${itemType}`);
        continue;
      }

      // Add lifecycle info for frontend dedup
      if (itemId) {
        transformed.itemId = itemId;
        transformed.lifecycle = event.type === 'item.started' ? 'started'
          : event.type === 'item.completed' ? 'completed' : 'other';
      }

      sendMessage(ws, {
        type: 'codex-response',
        data: transformed,
        sessionId: currentSessionId
      });

      // Extract and send token usage if available (normalized to match Claude format)
      if (event.type === 'turn.completed' && event.usage) {
        // Codex's input_tokens includes the cached ones; record them apart.
        const cached = event.usage.cached_input_tokens || 0;
        turnUsageRecorded = true;
        recordUsage(workingDirectory, { provider: 'codex', model: `${threadOptions.model}${threadOptions.modelReasoningEffort ? ` (${threadOptions.modelReasoningEffort})` : ''}`, input: Math.max(0, (event.usage.input_tokens || 0) - cached), output: event.usage.output_tokens, cacheRead: cached });
        const totalTokens = (event.usage.input_tokens || 0) + (event.usage.output_tokens || 0);
        sendMessage(ws, {
          type: 'token-budget',
          data: {
            used: totalTokens,
            total: getModelContextBudget(threadOptions.model)
          },
          sessionId: currentSessionId
        });
      }
    }

    // Send completion event
    // In a study each request runs in a new linked thread; the chat keeps its own id.
    sendMessage(ws, {
      type: 'codex-complete',
      sessionId: currentSessionId,
      actualSessionId: fresh ? sessionId : thread.id
    });

  } catch (error) {
    const session = activeCodexSessions.get(currentSessionId || trackingKey);
    const wasAborted =
      session?.status === 'aborted' ||
      error?.name === 'AbortError' ||
      String(error?.message || '').toLowerCase().includes('aborted');

    if (!wasAborted) {
      console.error('[Codex] Error:', error);

      // Extract a concise error — the SDK can dump 30k+ chars of raw JSON (full models API response)
      let errorMsg = String(lastCodexError || error?.message || 'Unknown error');

      if (/usage limit|usage_limit|quota|rate limit/i.test(errorMsg)) {
        // The account's limit: say so plainly, with Codex's own reset time.
        errorMsg = `Codex stopped: the OpenAI account's usage limit was reached. ${errorMsg.substring(0, 300)}`;
      } else if (errorMsg.includes('unknown variant `max`') || errorMsg.includes("unknown variant 'max'")) {
        // Known: models cache contains "max" effort level that the installed binary doesn't understand
        errorMsg = 'Codex binary is outdated: the installed version does not support the "max" reasoning tier returned by the API. Run: npm update -g @openai/codex — then restart the server.';
      } else if (errorMsg.includes('stream disconnected') || errorMsg.includes('failed to decode models')) {
        errorMsg = 'Codex failed to load the models list from OpenAI. This usually means the binary is outdated or the OPENAI_API_KEY is missing/expired.';
      } else if (errorMsg.includes('ENOENT') || errorMsg.includes('not found') || errorMsg.toLowerCase().includes('not installed')) {
        errorMsg = 'Codex binary not found. Install it with: npm install -g @openai/codex';
      } else if (errorMsg.includes('401') || errorMsg.toLowerCase().includes('unauthorized') || errorMsg.toLowerCase().includes('api key')) {
        errorMsg = 'Codex authentication failed. Set OPENAI_API_KEY in your .env file and restart the server.';
      } else {
        // Truncate anything else to a readable length
        errorMsg = errorMsg.substring(0, 400) + (errorMsg.length > 400 ? '…' : '');
      }

      sendMessage(ws, {
        type: 'codex-error',
        error: errorMsg,
        sessionId: currentSessionId
      });
    }

  } finally {
    if (budgetTimer) clearInterval(budgetTimer);
    // A failed or stopped turn still spent tokens: record them from Codex's session log.
    if (!turnUsageRecorded && codexThreadId) {
      const now = await codexThreadTotals(codexThreadId).catch(() => null);
      if (now) {
        const d = (k) => Math.max(0, (now[k] || 0) - (usageAtStart?.[k] || 0));
        const cached = d('cached_input_tokens');
        if (d('input_tokens') || d('output_tokens')) {
          recordUsage(workingDirectory, { provider: 'codex', model: `${modelLabel} (turn${lastCodexError ? 'failed' : 'stopped'})`,
            input: Math.max(0, d('input_tokens') - cached), output: d('output_tokens'), cacheRead: cached });
        }
      }
    }
    // Update session status
    if (currentSessionId) {
      const session = activeCodexSessions.get(currentSessionId);
      if (session) {
        session.status = session.status === 'aborted' ? 'aborted' : 'completed';
      }
    }
  }
}

/**
 * Abort an active Codex session
 * @param {string} sessionId - Session ID to abort
 * @returns {boolean} - Whether abort was successful
 */
export function abortCodexSession(sessionId) {
  const session = activeCodexSessions.get(sessionId);

  if (!session) {
    return false;
  }

  session.status = 'aborted';
  const abort = () => {
    try {
      session.abortController?.abort();
    } catch (error) {
      console.warn(`[Codex] Failed to abort session ${sessionId}:`, error);
    }
  };
  // On Windows, aborting ends codex.exe only: the MCP server and the commands it started keep
  // running. End the whole tree first (after codex.exe exits its children can't be found by parent).
  if (process.platform === 'win32' && session.startedAt) killCodexTree(session.startedAt).finally(abort);
  else abort();

  return true;
}

/** End the codex.exe this server started for a turn that began at startedAt, with its children. */
async function killCodexTree(startedAt) {
  const { execFile } = await import('child_process');
  const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? '' : String(out))));
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} AND Name='codex.exe'" | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.CreationDate.ToUniversalTime().ToString('o') }`]);
  const since = new Date(startedAt).getTime() - 2000;
  const candidates = out.split(/\r?\n/).map((l) => l.trim().split(' ')).filter(([pid, t]) => pid && t && new Date(t).getTime() >= since)
    .sort((a, b) => new Date(a[1]) - new Date(b[1]));
  if (candidates.length) await run('taskkill', ['/PID', candidates[0][0], '/T', '/F']);
}

/**
 * Check if a session is active
 * @param {string} sessionId - Session ID to check
 * @returns {boolean} - Whether session is active
 */
export function isCodexSessionActive(sessionId) {
  const session = activeCodexSessions.get(sessionId);
  return session?.status === 'running';
}

/**
 * Get all active sessions
 * @returns {Array} - Array of active session info
 */
export function getActiveCodexSessions() {
  const sessions = [];

  for (const [id, session] of activeCodexSessions.entries()) {
    if (session.status === 'running') {
      sessions.push({
        id,
        status: session.status,
        startedAt: session.startedAt
      });
    }
  }

  return sessions;
}

/**
 * Helper to send message via WebSocket or writer
 * @param {WebSocket|object} ws - WebSocket or response writer
 * @param {object} data - Data to send
 */
function sendMessage(ws, data) {
  try {
    if (ws.isSSEStreamWriter || ws.isWebSocketWriter) {
      // Writer handles stringification (SSEStreamWriter or WebSocketWriter)
      ws.send(data);
    } else if (typeof ws.send === 'function') {
      // Raw WebSocket - stringify here
      ws.send(JSON.stringify(data));
    }
  } catch (error) {
    console.error('[Codex] Error sending message:', error);
  }
}

// Clean up old completed sessions periodically
setInterval(() => {
  const now = Date.now();
  const maxAge = 30 * 60 * 1000; // 30 minutes

  for (const [id, session] of activeCodexSessions.entries()) {
    if (session.status !== 'running') {
      const startedAt = new Date(session.startedAt).getTime();
      if (now - startedAt > maxAge) {
        activeCodexSessions.delete(id);
      }
    }
  }
}, 5 * 60 * 1000); // Every 5 minutes
