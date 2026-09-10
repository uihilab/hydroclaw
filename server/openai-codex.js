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

// Track active sessions
const activeCodexSessions = new Map();

// Verified directly against the installed Codex CLI (ChatGPT-account login,
// no OPENAI_API_KEY set): every model except gpt-5.4-mini returns "model is
// not supported when using Codex with a ChatGPT account" — see
// shared/modelConstants.js's CODEX_MODELS comment. Those other options stay
// selectable in the UI for API-key-authenticated installs, so this app can't
// just remove them; it has to route around a bad selection here instead, at
// the one place that actually knows which auth mode is in effect for this
// process. Otherwise a stale saved preference (or picking "GPT-5.4" instead
// of "GPT-5.4 Mini" in the dropdown) silently breaks every message.
const CODEX_CHATGPT_AUTH_SAFE_MODEL = 'gpt-5.4-mini';

function resolveCodexModel(requestedModel, hasApiKey) {
  if (hasApiKey) return requestedModel; // API-key auth may genuinely support more models
  if (!requestedModel || requestedModel === CODEX_CHATGPT_AUTH_SAFE_MODEL) return requestedModel || CODEX_MODELS.DEFAULT;
  console.warn(`[openai-codex] '${requestedModel}' is not supported under ChatGPT-account auth — using '${CODEX_CHATGPT_AUTH_SAFE_MODEL}' instead.`);
  return CODEX_CHATGPT_AUTH_SAFE_MODEL;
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
export async function queryCodex(command, options = {}, ws) {
  const {
    sessionId,
    cwd,
    projectPath,
    model,
    permissionMode = 'default',
    sessionMode
  } = options;

  const workingDirectory = cwd || projectPath || process.cwd();
  const { sandboxMode, approvalPolicy } = mapPermissionModeToCodexOptions(permissionMode);

  let codex;
  let thread;
  let currentSessionId = sessionId;
  const abortController = new AbortController();

  try {
    // Initialize Codex SDK — pass API key from environment so authentication works
    const apiKey = process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY;
    codex = new Codex(apiKey ? { apiKey } : {});

    // Thread options with sandbox and approval settings
    const threadOptions = {
      workingDirectory,
      skipGitRepoCheck: true,
      sandboxMode,
      approvalPolicy,
      model: resolveCodexModel(model, !!apiKey)
    };

    // Start or resume thread
    if (sessionId) {
      thread = codex.resumeThread(sessionId, threadOptions);
    } else {
      thread = codex.startThread(threadOptions);
    }

    // Get the thread ID
    currentSessionId = thread.id || sessionId || `codex-${Date.now()}`;

    // Track the session
    activeCodexSessions.set(currentSessionId, {
      thread,
      codex,
      status: 'running',
      abortController,
      startedAt: new Date().toISOString()
    });

    // Send session created event
    sendMessage(ws, {
      type: 'session-created',
      sessionId: currentSessionId,
      provider: 'codex',
      mode: sessionMode || 'research'
    });

    // Execute with streaming
    const streamedTurn = await thread.runStreamed(command, {
      signal: abortController.signal
    });

    // Track items we've already sent to avoid duplicates
    const sentItems = new Map(); // itemId -> lifecycle stage

    for await (const event of streamedTurn.events) {
      // Check if session was aborted
      const session = activeCodexSessions.get(currentSessionId);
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
        const totalTokens = (event.usage.input_tokens || 0) + (event.usage.output_tokens || 0);
        sendMessage(ws, {
          type: 'token-budget',
          data: {
            used: totalTokens,
            total: 200000 // Default context window for Codex models
          },
          sessionId: currentSessionId
        });
      }
    }

    // Send completion event
    sendMessage(ws, {
      type: 'codex-complete',
      sessionId: currentSessionId,
      actualSessionId: thread.id
    });

  } catch (error) {
    const session = currentSessionId ? activeCodexSessions.get(currentSessionId) : null;
    const wasAborted =
      session?.status === 'aborted' ||
      error?.name === 'AbortError' ||
      String(error?.message || '').toLowerCase().includes('aborted');

    if (!wasAborted) {
      console.error('[Codex] Error:', error);

      // Extract a concise error — the SDK can dump 30k+ chars of raw JSON (full models API response)
      let errorMsg = String(error?.message || 'Unknown error');

      // Known: models cache contains "max" effort level that the installed binary doesn't understand
      if (errorMsg.includes('unknown variant `max`') || errorMsg.includes("unknown variant 'max'")) {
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
  try {
    session.abortController?.abort();
  } catch (error) {
    console.warn(`[Codex] Failed to abort session ${sessionId}:`, error);
  }

  return true;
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
