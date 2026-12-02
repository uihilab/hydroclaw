/**
 * Model endpoints for HydroClaw's own agent loop (server/agent/loop.js).
 *
 * Two request formats:
 *  - "job":    a job API that takes one prompt and returns the text in the
 *              response body, e.g. POST …/v1/jobs
 *              {"model", "input": {"prompt"}, "params", "app_id"} →
 *              {"status": "done", "result": {"response", "prompt_eval_count", "eval_count"}}.
 *              A job that is not done on return is polled at <url>/<id>.
 *  - "openai": an OpenAI-compatible /chat/completions endpoint.
 *
 * Saved endpoints live in ~/.hydroclaw/endpoints.json (server side, so the
 * loop can use them). Header values are never sent back to the browser.
 */
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { openaiCompatHeadroom } from '../utils/headroom.js';

const CONFIG_FILE = path.join(os.homedir(), '.hydroclaw', 'endpoints.json');
const POLL_MS = 2000;
const JOB_TIMEOUT_MS = 15 * 60 * 1000;

export const ENDPOINT_DEFAULTS = {
  format: 'job',
  params: { num_ctx: 16384, num_predict: 4096 },
  responsePath: 'result.response',
  contextTokens: 16384,
  maxSteps: 12,
};

// Built-in OpenAI-compatible providers (base URL, API-key env var).
const BUILTIN = {
  ollama: { url: 'http://localhost:11434/v1', keyEnv: null },
  lmstudio: { url: 'http://localhost:1234/v1', keyEnv: null },
  groq: { url: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
  together: { url: 'https://api.together.xyz/v1', keyEnv: 'TOGETHER_API_KEY' },
  mistral: { url: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY' },
  fireworks: { url: 'https://api.fireworks.ai/inference/v1', keyEnv: 'FIREWORKS_API_KEY' },
};

export const API_PROVIDERS = [...Object.keys(BUILTIN), 'openai-compatible'];

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'endpoint';

export async function readEndpoints() {
  try {
    const cfg = JSON.parse(await fs.readFile(CONFIG_FILE, 'utf8'));
    return { active: cfg.active || null, endpoints: Array.isArray(cfg.endpoints) ? cfg.endpoints : [] };
  } catch {
    return { active: null, endpoints: [] };
  }
}

async function writeEndpoints(cfg) {
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

/** Endpoint as shown to the browser: header names only, values masked. */
export function publicEndpoint(ep) {
  const headers = Object.fromEntries(Object.keys(ep.headers || {}).map((k) => [k, '••••']));
  return { ...ep, headers };
}

function normalize(input, previous = {}) {
  const ep = { ...ENDPOINT_DEFAULTS, ...previous, ...input };
  ep.id = previous.id || slug(input.id || input.label || input.model);
  ep.label = String(ep.label || ep.model || ep.id);
  if (!['job', 'openai'].includes(ep.format)) throw new Error('format must be "job" or "openai"');
  if (!/^https?:\/\//.test(String(ep.url || ''))) throw new Error('url must start with http:// or https://');
  if (!ep.model) throw new Error('model is required');
  if (ep.params && typeof ep.params !== 'object') throw new Error('params must be a JSON object');
  // A masked header value from the browser keeps the stored one.
  const headers = {};
  for (const [k, v] of Object.entries(input.headers || previous.headers || {})) {
    headers[k] = v === '••••' ? previous.headers?.[k] : v;
  }
  ep.headers = Object.fromEntries(Object.entries(headers).filter(([k, v]) => k && v));
  ep.contextTokens = Number(ep.contextTokens) || ENDPOINT_DEFAULTS.contextTokens;
  ep.maxSteps = Math.min(Math.max(Number(ep.maxSteps) || ENDPOINT_DEFAULTS.maxSteps, 1), 40);
  return ep;
}

export async function saveEndpoint(input, { activate = true } = {}) {
  const cfg = await readEndpoints();
  const idx = input.id ? cfg.endpoints.findIndex((e) => e.id === input.id) : -1;
  const ep = normalize(input, idx >= 0 ? cfg.endpoints[idx] : {});
  if (idx < 0 && cfg.endpoints.some((e) => e.id === ep.id)) ep.id = `${ep.id}-${Date.now().toString(36).slice(-4)}`;
  if (idx >= 0) cfg.endpoints[idx] = ep; else cfg.endpoints.push(ep);
  if (activate || !cfg.active) cfg.active = ep.id;
  await writeEndpoints(cfg);
  return ep;
}

export async function deleteEndpoint(id) {
  const cfg = await readEndpoints();
  cfg.endpoints = cfg.endpoints.filter((e) => e.id !== id);
  if (cfg.active === id) cfg.active = cfg.endpoints[0]?.id || null;
  await writeEndpoints(cfg);
}

export async function activateEndpoint(id) {
  const cfg = await readEndpoints();
  if (!cfg.endpoints.some((e) => e.id === id)) throw new Error(`No endpoint ${id}`);
  cfg.active = id;
  await writeEndpoints(cfg);
}

/**
 * Endpoint for a chat provider: the active saved endpoint for
 * "openai-compatible" (falling back to what the chat form sent), a built-in
 * OpenAI-compatible provider otherwise.
 */
export async function resolveEndpoint(provider, { model, baseUrl, apiKey, endpointId } = {}) {
  if (provider === 'openai-compatible') {
    const cfg = await readEndpoints();
    if (endpointId && !cfg.endpoints.some((e) => e.id === endpointId)) throw new Error(`No saved endpoint ${endpointId}`);
    const saved = cfg.endpoints.find((e) => e.id === (endpointId || cfg.active));
    if (saved) return saved;
    if (!baseUrl) throw new Error('No custom endpoint configured. Add one in Settings → Agents → Custom provider.');
    return { ...ENDPOINT_DEFAULTS, id: 'chat-form', label: model, format: 'openai', url: baseUrl, model, params: {},
      headers: apiKey || process.env.OPENAI_COMPAT_API_KEY ? { Authorization: `Bearer ${apiKey || process.env.OPENAI_COMPAT_API_KEY}` } : {} };
  }
  const b = BUILTIN[provider];
  if (!b) throw new Error(`Unknown provider ${provider}`);
  const key = b.keyEnv ? process.env[b.keyEnv] : null;
  if (b.keyEnv && !key) throw new Error(`${b.keyEnv} is not set in .env`);
  return { ...ENDPOINT_DEFAULTS, id: provider, label: provider, format: 'openai', url: b.url, model, params: {},
    headers: key ? { Authorization: `Bearer ${key}` } : {} };
}

const getPath = (obj, p) => String(p || '').split('.').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); }, { once: true });
});

async function postJson(url, body, headers, signal) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  const raw = await res.text();
  let json;
  try { json = JSON.parse(raw); } catch { json = null; }
  if (!res.ok) throw new Error(`${res.status} from ${url}: ${(json?.detail || json?.error?.message || json?.error || raw).toString().slice(0, 300)}`);
  if (!json) throw new Error(`Non-JSON response from ${url}: ${raw.slice(0, 200)}`);
  return json;
}

async function callJob(ep, prompt, signal, onWait) {
  let job = await postJson(ep.url, { model: ep.model, input: { prompt }, params: ep.params || {}, app_id: ep.appId || 'hydroclaw' }, ep.headers, signal);
  // A job still running when the server's sync wait ends comes back as
  // {job_id, status: "running", timed_out: true}; poll <url>/<id> for the record.
  const jobId = job?.id || job?.job_id;
  const started = Date.now();
  while (job && !['done', 'failed', 'error', 'cancelled'].includes(job.status) && jobId) {
    if (Date.now() - started > JOB_TIMEOUT_MS) throw new Error(`Job ${jobId} did not finish in ${JOB_TIMEOUT_MS / 60000} min`);
    await sleep(POLL_MS, signal);
    onWait?.(Math.round((Date.now() - started) / 1000));
    const res = await fetch(`${ep.url.replace(/\/$/, '')}/${jobId}`, { headers: ep.headers, signal });
    job = await res.json();
  }
  if (job.status && job.status !== 'done') {
    const detail = JSON.stringify(job.error || '').slice(0, 300);
    // Ollama answers 500 "EOF" when its model runner exits mid-request: the prompt
    // holds text the model's tokenizer reads as control tokens, or the server ran
    // out of GPU memory.
    const hint = /ollama 500[\s\S]*EOF/.test(detail)
      ? ` The Ollama runner on ${new URL(ep.url).host} exited while reading the prompt (about ${Math.round(prompt.length / 3.2)} tokens): the prompt may contain the model's special tokens, or the server ran out of GPU memory (see its Ollama log).`
      : '';
    throw new Error(`Job ${jobId || ''} ${job.status}: ${detail}${hint}`);
  }
  const text = getPath(job, ep.responsePath || ENDPOINT_DEFAULTS.responsePath);
  if (typeof text !== 'string') throw new Error(`No text at "${ep.responsePath}" in the job response`);
  // Servers that do not report prompt_eval_count get an estimate from the prompt length.
  return { text, usage: { input: job.result?.prompt_eval_count || Math.round(prompt.length / 3.2), output: job.result?.eval_count || 0 } };
}

// Job-API settings (Ollama's num_ctx, num_predict) that strict OpenAI-compatible
// servers reject as unknown arguments.
const JOB_ONLY_PARAMS = ['num_ctx', 'num_predict'];

async function callOpenAI(ep, messages, signal) {
  // Context compression: known endpoints go through the local Headroom proxy, which forwards to ep.url.
  const hr = await openaiCompatHeadroom(ep.url, ep.projectPath);
  const headers = { ...ep.headers, ...(hr?.defaultHeaders || {}) };
  const url = `${(hr?.baseURL || ep.url).replace(/\/$/, '')}/chat/completions`;
  const params = Object.fromEntries(Object.entries(ep.params || {}).filter(([k]) => !JOB_ONLY_PARAMS.includes(k)));
  const body = { model: ep.model, messages, temperature: 0.2, stream: false, ...params };
  let json;
  try {
    json = await postJson(url, body, headers, signal);
  } catch (e) {
    // Reasoning models (OpenAI o-series, GPT-5) accept only the default temperature.
    if (!/temperature/i.test(e.message) || 'temperature' in params) throw e;
    delete body.temperature;
    json = await postJson(url, body, headers, signal);
  }
  const text = json.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw new Error(`No message content in the response from ${url}`);
  // prompt_tokens includes cached tokens (prompt_tokens_details.cached_tokens).
  const cached = json.usage?.prompt_tokens_details?.cached_tokens || 0;
  return { text, usage: { input: Math.max(0, (json.usage?.prompt_tokens || 0) - cached), output: json.usage?.completion_tokens || 0, cacheRead: cached } };
}

/**
 * One model call. `system` and `turns` ([{role: 'user'|'assistant', content}])
 * are sent as chat messages, or flattened into one prompt for the job format.
 */
export async function complete(ep, { system, turns }, signal, onWait) {
  if (ep.format === 'openai') {
    return callOpenAI(ep, [{ role: 'system', content: system }, ...turns], signal);
  }
  const transcript = turns.map((t) => `<|${t.role}|>\n${t.content}`).join('\n\n');
  return callJob(ep, `${system}\n\n${transcript}\n\n<|assistant|>\n`, signal, onWait);
}
