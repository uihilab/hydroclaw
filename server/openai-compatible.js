import OpenAI from 'openai';
import crypto from 'crypto';
import { openaiCompatHeadroom } from './utils/headroom.js';

// Map provider ID to default base URL
const PROVIDER_BASE_URLS = {
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  groq: 'https://api.groq.com/openai/v1',
  together: 'https://api.together.xyz/v1',
  mistral: 'https://api.mistral.ai/v1',
  fireworks: 'https://api.fireworks.ai/inference/v1',
  'openai-compatible': null, // user must supply
};

// Map provider to env var for API key
const PROVIDER_API_KEY_ENV = {
  groq: 'GROQ_API_KEY',
  together: 'TOGETHER_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  fireworks: 'FIREWORKS_API_KEY',
  ollama: null, // no key needed
  lmstudio: null, // no key needed
  'openai-compatible': 'OPENAI_COMPAT_API_KEY',
};

// Active sessions map for abort support
const activeSessions = new Map();

export async function queryOpenAICompatible(prompt, options, ws) {
  const {
    cwd,
    sessionId = crypto.randomUUID(),
    model,
    baseUrl: customBaseUrl,
    apiKey: customApiKey,
    provider = 'openai-compatible',
    messages: previousMessages = [],
    permissionMode = 'default',
  } = options;

  // Resolve base URL
  const baseURL = customBaseUrl || PROVIDER_BASE_URLS[provider];
  if (!baseURL) {
    ws.send(JSON.stringify({ type: 'openai-compat-error', sessionId, error: 'No base URL configured for provider: ' + provider }));
    return;
  }

  // Resolve API key
  const envKeyName = PROVIDER_API_KEY_ENV[provider];
  const apiKey = customApiKey || (envKeyName && process.env[envKeyName]) || 'ollama'; // Ollama accepts any non-empty string

  // Context compression: known endpoints go through the local Headroom proxy, which forwards to baseURL.
  const client = new OpenAI({ baseURL, apiKey, ...((await openaiCompatHeadroom(baseURL, cwd)) || {}) });

  // Build message history
  const messages = [
    ...previousMessages,
    { role: 'user', content: prompt },
  ];

  // Notify frontend that streaming is starting
  ws.send(JSON.stringify({ type: 'openai-compat-start', sessionId, provider, model }));

  // Create abort controller
  const abortController = new AbortController();
  activeSessions.set(sessionId, { abortController });

  let fullContent = '';
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    const stream = await client.chat.completions.create({
      model,
      messages,
      stream: true,
      temperature: 0.2,
      max_tokens: 8192,
    }, { signal: abortController.signal });

    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        fullContent += delta;
        ws.send(JSON.stringify({
          type: 'openai-compat-delta',
          sessionId,
          delta,
          provider,
        }));
      }

      // Accumulate usage if provided
      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens || 0;
        outputTokens = chunk.usage.completion_tokens || 0;
      }
    }

    ws.send(JSON.stringify({
      type: 'openai-compat-complete',
      sessionId,
      provider,
      content: fullContent,
      usage: { inputTokens, outputTokens },
    }));

  } catch (err) {
    if (err.name === 'AbortError' || err.message?.includes('abort')) {
      ws.send(JSON.stringify({ type: 'openai-compat-aborted', sessionId }));
    } else {
      console.error('[openai-compatible] Error:', err.message);
      ws.send(JSON.stringify({
        type: 'openai-compat-error',
        sessionId,
        error: err.message || 'Unknown error from provider',
        provider,
        baseURL,
      }));
    }
  } finally {
    activeSessions.delete(sessionId);
  }
}

export function abortOpenAICompatSession(sessionId) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.abortController.abort();
    activeSessions.delete(sessionId);
  }
}

export async function checkProviderHealth(provider, customBaseUrl) {
  const baseURL = customBaseUrl || PROVIDER_BASE_URLS[provider];
  if (!baseURL) return { available: false, reason: 'No base URL' };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${baseURL}/models`, {
      signal: controller.signal,
      headers: { 'Authorization': 'Bearer ollama' },
    });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      const models = data.data?.map(m => m.id) || [];
      return { available: true, models };
    }
    return { available: false, reason: `HTTP ${res.status}` };
  } catch (err) {
    return { available: false, reason: err.message };
  }
}
