/**
 * server/utils/llmSingleTurn.js
 * ──────────────────────────────
 * Runs a single, tool-free, non-conversational turn through whichever provider
 * is already configured in this app (reusing queryClaudeSDK / queryCodex /
 * spawnGemini — the exact same auth each already has for chat, no separate
 * API key needed here). Shared by server/routes/internal.js's /classify (used
 * by core/'s MCP server) and server/routes/hydro-intelligence.js's
 * /monitor-chat (used by the Hydro Monitor dashboard's embedded chat widget).
 */

import { queryClaudeSDK, resolveToolApproval } from '../claude-sdk.js';
import { queryCodex } from '../openai-codex.js';
import { spawnGemini } from '../gemini-cli.js';

const DEFAULT_TIMEOUT_MS = 45000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runWithClaude(prompt, cwd, timeoutMs) {
  let text = '';
  const done = new Promise((resolve, reject) => {
    const stubWs = {
      send(msg) {
        try {
          if (msg.type === 'claude-permission-request') {
            resolveToolApproval(msg.requestId, { behavior: 'deny', message: 'Tools are disabled for single-turn calls' });
            return;
          }
          if (msg.type === 'claude-response') {
            const data = msg.data;
            if (data?.type === 'result' && typeof data.result === 'string') {
              text = data.result;
            } else if (data?.type === 'assistant' && Array.isArray(data.message?.content)) {
              const blocks = data.message.content.filter((c) => c.type === 'text').map((c) => c.text);
              if (blocks.length) text = blocks.join('');
            }
            return;
          }
          if (msg.type === 'claude-complete') {
            resolve();
            return;
          }
          if (msg.type === 'claude-error') {
            reject(new Error(msg.error || 'Claude SDK error'));
          }
        } catch (e) {
          reject(e);
        }
      },
    };

    queryClaudeSDK(prompt, {
      cwd,
      permissionMode: 'default',
      toolsSettings: { allowedTools: [], disallowedTools: [], skipPermissions: false },
    }, stubWs).catch(reject);
  });

  await withTimeout(done, timeoutMs, 'Claude single-turn call');
  return text;
}

async function runWithCodex(prompt, cwd, timeoutMs) {
  let text = '';
  const done = new Promise((resolve, reject) => {
    const stubWs = {
      isSSEStreamWriter: true, // tells openai-codex.js's sendMessage() to pass raw objects, not JSON strings
      send(msg) {
        try {
          if (msg.type === 'codex-response' && msg.data?.itemType === 'agent_message') {
            const content = msg.data.message?.content;
            if (typeof content === 'string' && content.trim()) {
              text = content;
            }
            return;
          }
          if (msg.type === 'codex-complete') {
            resolve();
            return;
          }
          if (msg.type === 'codex-error') {
            reject(new Error(msg.error || 'Codex error'));
          }
        } catch (e) {
          reject(e);
        }
      },
    };

    queryCodex(prompt, { cwd, permissionMode: 'default' }, stubWs).catch(reject);
  });

  await withTimeout(done, timeoutMs, 'Codex single-turn call');
  return text;
}

async function runWithGemini(prompt, cwd, timeoutMs) {
  let text = '';
  const done = new Promise((resolve, reject) => {
    const stubWs = {
      send(msg) {
        try {
          if (msg.type === 'claude-permission-request') {
            // gemini-cli.js reuses the same permission-request/approval shape as Claude.
            resolveToolApproval(msg.requestId, { behavior: 'deny', message: 'Tools are disabled for single-turn calls' });
            return;
          }
          if (msg.type === 'gemini-response' && msg.data?.type === 'content_block_delta') {
            const delta = msg.data.delta;
            if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
              text += delta.text;
            }
            return;
          }
          if (msg.type === 'gemini-complete') {
            resolve();
            return;
          }
          if (msg.type === 'gemini-error') {
            reject(new Error(msg.error || 'Gemini CLI error'));
          }
        } catch (e) {
          reject(e);
        }
      },
    };

    spawnGemini(prompt, { cwd, permissionMode: 'default' }, stubWs).catch(reject);
  });

  await withTimeout(done, timeoutMs, 'Gemini single-turn call');
  return text;
}

/**
 * Run a single non-tool, non-conversational turn through the given provider.
 * @param {'claude'|'codex'|'gemini'} provider
 * @param {string} prompt
 * @param {string} cwd
 * @param {number} [timeoutMs]
 * @returns {Promise<string>} the raw text response
 */
export async function runSingleTurn(provider, prompt, cwd, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (provider === 'claude') return runWithClaude(prompt, cwd, timeoutMs);
  if (provider === 'codex') return runWithCodex(prompt, cwd, timeoutMs);
  if (provider === 'gemini') return runWithGemini(prompt, cwd, timeoutMs);
  throw new Error(`Unknown provider '${provider}'`);
}
