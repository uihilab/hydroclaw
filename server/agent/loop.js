/**
 * HydroClaw's own agent loop, for models that come without an agent CLI
 * (a job API such as a lab inference server, or any OpenAI-compatible
 * endpoint). The model replies with text; HydroClaw parses
 * [tool_call]{"name", "arguments"}[/tool_call] blocks (or the Qwen/Hermes
 * <tool_call> form), runs the tool through the hydroclaw MCP server or the
 * project file tools, and feeds the result back as [tool_response], until the
 * model answers without a tool call. The prompt uses brackets because
 * <tool_call> and <tool_response> are special tokens for Qwen models, and
 * Ollama's runner exits (500 EOF) when it reads them inside a raw prompt.
 *
 * Messages to the browser reuse the Claude shapes (claude-response with
 * assistant/user content blocks, claude-status, claude-complete,
 * claude-error), so tool cards and history render with the existing UI.
 */
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { resolveEndpoint, complete } from './endpoints.js';
import { listTools, toolCatalog, callTool } from './tools.js';
import { appendEntries, readEntries, readSummary, writeSummary, userText } from './sessions.js';
import { recordUsage } from '../utils/usage.js';
import { writeProjectTemplates } from '../templates/index.js';

const INSTRUCTIONS_MAX_CHARS = 8000;
const TOOL_RESULT_CHARS = 3000;      // latest results
const OLD_TOOL_RESULT_CHARS = 400;   // results older than the last few
const KEEP_FULL_RESULTS = 3;
const RESPONSE_RESERVE_TOKENS = 2000;
const CHARS_PER_TOKEN = 3.2;
// Compaction: when the history passes COMPACT_AT of its budget, everything but
// the newest KEEP_RECENT of it is summarized once and sent as that summary.
const COMPACT_AT = 0.8;
const KEEP_RECENT = 0.4;
const SUMMARY_INPUT_CHARS = 60000;
const SUMMARY_MAX_CHARS = 6000;
const SUMMARY_PROMPT = [
  'You condense a research conversation between a user and the HydroClaw agent so the agent can continue it.',
  'Keep: the user\'s question and every decision or preference they stated; the study scope; each result with its number, units and the run or file it came from; files written; tools run and whether they worked; open problems; and what the user asked to do next.',
  'Drop greetings, repeated tool output and reasoning that led nowhere. Never round or invent numbers.',
  'Write at most 400 words of terse bullet points, grouped under: Goal, Decisions, Results, Files, Open, Next.',
].join(' ');

const active = new Map();

export function abortAgentSession(sessionId) {
  const run = active.get(sessionId);
  if (!run) return false;
  run.abort();
  return true;
}

export const isAgentSessionActive = (sessionId) => active.has(sessionId);
export const activeAgentSessions = () => [...active.keys()];

async function projectInstructions(projectPath) {
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const text = await fs.readFile(path.join(projectPath, name), 'utf8').catch(() => null);
    if (text) return text.length > INSTRUCTIONS_MAX_CHARS ? `${text.slice(0, INSTRUCTIONS_MAX_CHARS)}\n[… truncated]` : text;
  }
  return '';
}

function systemPrompt(projectPath, catalog, instructions) {
  return [
    `You are the HydroClaw research agent for the project at ${projectPath}. You act only through the tools listed below; you cannot run shell commands or scripts.`,
    '',
    '## Calling a tool',
    'Reply with one tool call and nothing after it:',
    '[tool_call]',
    '{"name": "<tool name>", "arguments": {<arguments as JSON>}}',
    '[/tool_call]',
    'The result comes back in [tool_response]. Call one tool at a time and wait for its result. project_path is filled in for you. When you have what you need, answer the user in plain text with no tool call. Quote numbers only from tool responses; never invent results or references. Keep your private reasoning brief: decide, then act.',
    '',
    '## Tools',
    catalog,
    instructions ? `\n## Project instructions\n${instructions}` : '',
  ].join('\n');
}

const toolCallText = (name, input) => `[tool_call]\n${JSON.stringify({ name, arguments: input })}\n[/tool_call]`;

/**
 * Session entries → model turns, newest results kept longest, fitted to the
 * context window. lead (a summary of what came before) goes first.
 */
function buildTurns(entries, budgetTokens, lead = null) {
  const resultIds = entries.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])
    .filter((p) => p.type === 'tool_result').map((p) => p.tool_use_id));
  const recent = new Set(resultIds.slice(-KEEP_FULL_RESULTS));
  const names = new Map();
  const turns = [];
  for (const e of entries) {
    const c = e.message?.content;
    if (e.type === 'user' && typeof c === 'string') {
      turns.push({ role: 'user', content: c });
    } else if (e.type === 'assistant' && Array.isArray(c)) {
      const parts = c.map((p) => {
        if (p.type === 'text') return p.text;
        if (p.type === 'tool_use') { names.set(p.id, p.name); return toolCallText(p.name, p.input); }
        return '';
      }).filter(Boolean);
      if (parts.length) turns.push({ role: 'assistant', content: parts.join('\n') });
    } else if (e.type === 'user' && Array.isArray(c)) {
      const parts = c.filter((p) => p.type === 'tool_result').map((p) => {
        const max = recent.has(p.tool_use_id) ? TOOL_RESULT_CHARS : OLD_TOOL_RESULT_CHARS;
        const body = String(p.content ?? '');
        const clipped = body.length > max ? `${body.slice(0, max)}\n[… ${body.length - max} characters omitted]` : body;
        return `[tool_response name="${names.get(p.tool_use_id) || 'tool'}"${p.is_error ? ' error="true"' : ''}]\n${clipped}\n[/tool_response]`;
      });
      if (parts.length) turns.push({ role: 'user', content: parts.join('\n') });
    }
  }
  // Keep the newest turns that fit; the summary, or else the first user message, stays as context.
  const cost = (t) => Math.ceil(t.content.length / CHARS_PER_TOKEN) + 4;
  const kept = [];
  let used = lead ? cost(lead) : 0;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    if (used + cost(turns[i]) > budgetTokens && kept.length) break;
    kept.unshift(turns[i]);
    used += cost(turns[i]);
  }
  if (lead) kept.unshift(lead);
  else if (kept.length < turns.length) {
    const first = turns[0];
    const note = { role: 'user', content: '[Earlier turns omitted to fit the context window. Call get_study if you need the current state.]' };
    if (first && first.role === 'user' && used + cost(first) + 20 <= budgetTokens) kept.unshift(first, note);
    else kept.unshift(note);
  }
  // Chat APIs expect alternating roles: merge consecutive same-role turns.
  return kept.reduce((acc, t) => {
    const last = acc[acc.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.content}`; else acc.push({ ...t });
    return acc;
  }, []);
}

const estimate = (turns) => turns.reduce((n, t) => n + Math.ceil(t.content.length / CHARS_PER_TOKEN) + 4, 0);
const isUserText = (e) => e.type === 'user' && typeof e.message?.content === 'string';

/**
 * The turns to send for this step. When the unsummarized history passes
 * COMPACT_AT of the budget, the older part (up to a user message, so a tool
 * call is never split from its result) is folded into the running summary.
 */
export async function contextTurns({ projectPath, sessionId, ep, budget, signal, onStatus, onUsage }) {
  const entries = await readEntries(projectPath, sessionId);
  let summary = await readSummary(projectPath, sessionId);
  const start = summary?.upTo || 0;
  if (estimate(buildTurns(entries.slice(start), Infinity)) > budget * COMPACT_AT) {
    let split = start;
    for (let i = entries.length - 1; i > start; i -= 1) {
      if (estimate(buildTurns(entries.slice(i), Infinity)) > budget * KEEP_RECENT) break;
      if (isUserText(entries[i])) split = i;
    }
    if (split > start) {
      onStatus('Summarizing the earlier conversation to save context…');
      const older = buildTurns(entries.slice(start, split), Infinity)
        .map((t) => `${t.role === 'user' ? 'USER/TOOLS' : 'AGENT'}: ${t.content}`).join('\n\n').slice(-SUMMARY_INPUT_CHARS);
      const content = `${summary ? `Summary so far:\n${summary.text}\n\n` : ''}Conversation to fold in:\n${older}`;
      const { text, usage } = await complete(ep, { system: SUMMARY_PROMPT, turns: [{ role: 'user', content }] }, signal);
      onUsage(usage);
      const brief = stripThinking(text).slice(0, SUMMARY_MAX_CHARS);
      if (brief) {
        summary = { upTo: split, text: brief, at: new Date().toISOString() };
        await writeSummary(projectPath, sessionId, summary);
      }
    }
  }
  const lead = summary ? { role: 'user', content: `[Summary of the earlier conversation]\n${summary.text}` } : null;
  return buildTurns(entries.slice(summary?.upTo || 0), budget, lead);
}

function stripThinking(text) {
  return String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').trim();
}

/** Parse the first tool call in a reply → {before, call: {name, input} | null, error}. */
export function parseReply(reply) {
  const text = stripThinking(reply);
  let m = text.match(/[<[]tool_call[>\]]\s*([\s\S]*?)\s*(?:[<[]\/tool_call[>\]]|$)/);
  let before = m ? text.slice(0, m.index).trim() : text;
  let body = m?.[1];
  if (!m) {
    // Fallback: a bare or fenced JSON object with name + arguments.
    const f = text.match(/```(?:json)?\s*(\{[\s\S]*?"name"[\s\S]*?\})\s*```/) || (/^\s*\{[\s\S]*"name"[\s\S]*\}\s*$/.test(text) ? [text, text] : null);
    if (!f) return { before: text, call: null, error: null };
    body = f[1];
    before = text.slice(0, text.indexOf(f[0])).trim();
  }
  body = body.replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    const obj = JSON.parse(body);
    let input = obj.arguments ?? obj.parameters ?? obj.input ?? {};
    if (typeof input === 'string') input = input.trim() ? JSON.parse(input) : {};
    if (!obj.name || typeof input !== 'object') throw new Error('needs "name" and an "arguments" object');
    return { before, call: { name: String(obj.name), input }, error: null };
  } catch (e) {
    return { before, call: null, error: `Could not parse the tool call (${e.message}). Reply again with valid JSON inside [tool_call]…[/tool_call].` };
  }
}

/**
 * Run one user turn.
 * options: {projectPath, sessionId, provider, model, baseUrl, apiKey, sessionMode}
 */
export async function runAgent(command, options, writer) {
  const projectPath = options.projectPath || options.cwd;
  const provider = options.provider || 'openai-compatible';
  const isNew = !options.sessionId;
  const sessionId = options.sessionId || crypto.randomUUID();
  // One turn at a time per session: a second one would interleave its entries with the
  // running turn's and, on finishing, drop that turn from the active list.
  if (active.has(sessionId)) {
    writer.send({ type: 'claude-status', sessionId, data: { message: 'Still working on the previous message; send this one when it has finished.', can_interrupt: true } });
    return { sessionId, finished: false, busy: true };
  }
  const controller = new AbortController();
  active.set(sessionId, controller);
  writer.setSessionId?.(sessionId);
  const send = (msg) => writer.send({ ...msg, sessionId });
  // Tokens this turn has used so far, shown live in the status bar.
  let turnTokens = 0;
  const status = (message) => send({ type: 'claude-status', data: { message, can_interrupt: true, tokens: turnTokens } });

  try {
    if (!projectPath) throw new Error('No project selected');
    // projectPath files the study's Headroom savings (endpoints.js callOpenAI).
    const ep = { ...(await resolveEndpoint(provider, { model: options.model, baseUrl: options.baseUrl, apiKey: options.apiKey, endpointId: options.endpointId })), projectPath };
    await appendEntries(projectPath, sessionId, [{ type: 'user', provider, model: ep.model, message: { role: 'user', content: command } }]);
    if (isNew) writer.send({ type: 'session-created', sessionId, provider, mode: options.sessionMode || 'research' });

    status(`Loading tools for ${ep.label}…`);
    // Unedited instruction files follow the current templates before they are read.
    await writeProjectTemplates(projectPath).catch(() => {});
    const [tools, instructions] = await Promise.all([listTools(options.allowTools || null), projectInstructions(projectPath)]);
    const system = systemPrompt(projectPath, toolCatalog(tools), instructions);
    const historyBudget = ep.contextTokens - Math.ceil(system.length / CHARS_PER_TOKEN) - RESPONSE_RESERVE_TOKENS;
    if (historyBudget < 1000) throw new Error(`The instructions and tool list fill ${ep.label}'s ${ep.contextTokens}-token context. Raise its context size in Settings.`);

    let finished = false;
    let emptyReplies = 0;
    for (let step = 1; step <= ep.maxSteps; step += 1) {
      if (controller.signal.aborted) throw new Error('aborted');
      const turns = await contextTurns({
        projectPath, sessionId, ep, budget: historyBudget, signal: controller.signal, onStatus: status,
        onUsage: (u) => {
          recordUsage(projectPath, { provider: `${provider}:${ep.model}`, input: u.input, output: u.output, cacheRead: u.cacheRead }).catch(() => {});
          turnTokens += (u.input || 0) + (u.output || 0);
        },
      });
      if (emptyReplies) turns.push({ role: 'user', content: 'Your last reply was empty. Reply now with one tool call or the answer; keep your reasoning brief.' });
      status(`${ep.label} is thinking (step ${step} of up to ${ep.maxSteps})…`);
      const { text, usage } = await complete(ep, { system, turns }, controller.signal,
        (secs) => status(`${ep.label} is still working on step ${step} (${Math.floor(secs / 60)}m ${secs % 60}s)…`));
      recordUsage(projectPath, { provider: `${provider}:${ep.model}`, input: usage.input, output: usage.output, cacheRead: usage.cacheRead }).catch(() => {});
      turnTokens += (usage.input || 0) + (usage.output || 0);

      const { before, call, error } = parseReply(text);
      if (!before && !call && !error) {
        // Thinking models can spend the whole output budget on hidden reasoning.
        emptyReplies += 1;
        if (emptyReplies >= 2) {
          throw new Error(`${ep.label} returned an empty reply twice: its hidden reasoning used the whole output budget (num_predict ${ep.params?.num_predict ?? 'unset'}, ${usage.output} tokens). Raise num_predict in Settings, or have the server pass think: false.`);
        }
        continue;
      }
      emptyReplies = 0;
      if (error) {
        const id = `call_${crypto.randomUUID().slice(0, 8)}`;
        const content = [...(before ? [{ type: 'text', text: before }] : []), { type: 'tool_use', id, name: 'invalid_tool_call', input: { reply: stripThinking(text).slice(0, 500) } }];
        const result = [{ type: 'tool_result', tool_use_id: id, content: error, is_error: true }];
        await appendEntries(projectPath, sessionId, [{ type: 'assistant', message: { role: 'assistant', content } }, { type: 'user', message: { role: 'user', content: result } }]);
        send({ type: 'claude-response', data: { type: 'assistant', message: { role: 'assistant', content } } });
        send({ type: 'claude-response', data: { type: 'user', message: { role: 'user', content: result } } });
        continue;
      }
      if (!call) {
        const content = [{ type: 'text', text: before || '(no reply)' }];
        await appendEntries(projectPath, sessionId, [{ type: 'assistant', message: { role: 'assistant', content } }]);
        send({ type: 'claude-response', data: { type: 'assistant', message: { role: 'assistant', content } } });
        finished = true;
        break;
      }

      const id = `call_${crypto.randomUUID().slice(0, 8)}`;
      const content = [...(before ? [{ type: 'text', text: before }] : []), { type: 'tool_use', id, name: call.name, input: call.input }];
      await appendEntries(projectPath, sessionId, [{ type: 'assistant', message: { role: 'assistant', content } }]);
      send({ type: 'claude-response', data: { type: 'assistant', message: { role: 'assistant', content } } });

      status(`Running ${call.name}…`);
      const res = options.allowTools && !options.allowTools.includes(call.name)
        ? { text: `Tool "${call.name}" is not available here. Use one of: ${options.allowTools.join(', ')}`, isError: true }
        : await callTool(call.name, call.input, projectPath);
      const result = [{ type: 'tool_result', tool_use_id: id, content: res.text, is_error: res.isError }];
      await appendEntries(projectPath, sessionId, [{ type: 'user', message: { role: 'user', content: result } }]);
      send({ type: 'claude-response', data: { type: 'user', message: { role: 'user', content: result } } });
    }

    if (!finished) {
      const content = [{ type: 'text', text: `Stopped after ${ep.maxSteps} steps without a final answer. Say "continue" to let me keep going, or raise the step limit in Settings.` }];
      await appendEntries(projectPath, sessionId, [{ type: 'assistant', message: { role: 'assistant', content } }]);
      send({ type: 'claude-response', data: { type: 'assistant', message: { role: 'assistant', content } } });
    }
    send({ type: 'claude-complete', exitCode: 0, isNewSession: isNew });
    return { sessionId, finished };
  } catch (e) {
    if (controller.signal.aborted) {
      send({ type: 'claude-complete', exitCode: 1, aborted: true });
    } else {
      send({ type: 'claude-error', error: e.message });
    }
  } finally {
    active.delete(sessionId);
  }
}

// For tests of the prompt builder.
export const _internals = { buildTurns, systemPrompt, userText };
