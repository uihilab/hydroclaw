/**
 * Centralized Model Definitions
 * Single source of truth for all supported AI models
 */

/**
 * Claude (Anthropic) Models
 *
 * Note: Claude uses two different formats:
 * - SDK format ('sonnet', 'opus') - used by the UI and claude-sdk.js
 * - API format ('claude-sonnet-4.5') - used by slash commands for display
 */
export const CLAUDE_MODELS = {
  // Models in SDK format (what the actual SDK accepts)
  OPTIONS: [
    { value: 'sonnet', label: 'Sonnet' },
    { value: 'opus', label: 'Opus' },
    { value: 'haiku', label: 'Haiku' },
    { value: 'opusplan', label: 'Opus (Plan Mode Only)' },
    { value: 'sonnet[1m]', label: 'Sonnet [1M]' },
    { value: 'claude-opus-4-6', label: 'Opus 4.6' }
  ],

  DEFAULT: (typeof process !== 'undefined' && process.env?.ANTHROPIC_MODEL) || 'claude-opus-4-6'
};

/**
 * Cursor Models
 */
export const CURSOR_MODELS = {
  OPTIONS: [
    { value: 'gpt-5.2-high', label: 'GPT-5.2 High' },
    { value: 'gemini-3-pro', label: 'Gemini 3 Pro' },
    { value: 'opus-4.5-thinking', label: 'Claude 4.5 Opus (Thinking)' },
    { value: 'gpt-5.2', label: 'GPT-5.2' },
    { value: 'gpt-5.1', label: 'GPT-5.1' },
    { value: 'gpt-5.1-high', label: 'GPT-5.1 High' },
    { value: 'composer-1', label: 'Composer 1' },
    { value: 'auto', label: 'Auto' },
    { value: 'sonnet-4.5', label: 'Claude 4.5 Sonnet' },
    { value: 'sonnet-4.5-thinking', label: 'Claude 4.5 Sonnet (Thinking)' },
    { value: 'opus-4.5', label: 'Claude 4.5 Opus' },
    { value: 'gpt-5.1-codex', label: 'GPT-5.1 Codex' },
    { value: 'gpt-5.1-codex-high', label: 'GPT-5.1 Codex High' },
    { value: 'gpt-5.1-codex-max', label: 'GPT-5.1 Codex Max' },
    { value: 'gpt-5.1-codex-max-high', label: 'GPT-5.1 Codex Max High' },
    { value: 'opus-4.1', label: 'Claude 4.1 Opus' },
    { value: 'grok', label: 'Grok' }
  ],

  DEFAULT: 'gpt-5'
};

/**
 * Codex (OpenAI) Models
 */
export const CODEX_MODELS = {
  OPTIONS: [
    { value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini' },
    { value: 'gpt-5.4', label: 'GPT-5.4' },
    { value: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' },
    { value: 'gpt-5.2-codex', label: 'GPT-5.2 Codex' },
    { value: 'gpt-5.2', label: 'GPT-5.2' },
    { value: 'gpt-5.1-codex-max', label: 'GPT-5.1 Codex Max' },
    { value: 'o3', label: 'O3' },
    { value: 'o4-mini', label: 'O4-mini' }
  ],

  // Verified directly against the installed Codex CLI (v0.153.1, ChatGPT-account
  // login): every other option above (including the -codex suffixed ones)
  // returns "model is not supported when using Codex with a ChatGPT account" —
  // gpt-5.4-mini is the only one that actually runs. Non-mini/non-default
  // models may still work for API-key-authenticated installs, so they're left
  // in the list rather than removed.
  DEFAULT: 'gpt-5.4-mini'
};

/**
 * Gemini (Google) Models
 */
export const GEMINI_MODELS = {
  OPTIONS: [
    { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview' },
    { value: 'gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash Lite Preview' },
    { value: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview' },
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' }
  ],

  DEFAULT: 'gemini-3-flash-preview'
};

export const OLLAMA_MODELS = {
  DEFAULT: 'llama3.1:8b',
  OPTIONS: [
    { value: 'llama3.1:8b', label: 'Llama 3.1 8B' },
    { value: 'llama3.1:70b', label: 'Llama 3.1 70B' },
    { value: 'llama3.3:70b', label: 'Llama 3.3 70B' },
    { value: 'qwen2.5-coder:32b', label: 'Qwen 2.5 Coder 32B' },
    { value: 'qwen2.5-coder:7b', label: 'Qwen 2.5 Coder 7B' },
    { value: 'mistral:7b', label: 'Mistral 7B' },
    { value: 'codestral:22b', label: 'Codestral 22B' },
    { value: 'deepseek-coder-v2:16b', label: 'DeepSeek Coder V2 16B' },
    { value: 'custom', label: 'Custom (enter model name)' },
  ],
};

export const GROQ_MODELS = {
  DEFAULT: 'llama-3.3-70b-versatile',
  OPTIONS: [
    { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
    { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
    { value: 'llama-3.1-70b-versatile', label: 'Llama 3.1 70B' },
    { value: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B' },
    { value: 'gemma2-9b-it', label: 'Gemma 2 9B' },
    { value: 'llama3-groq-70b-8192-tool-use-preview', label: 'Llama 3 70B Tool Use' },
  ],
};

export const TOGETHER_MODELS = {
  DEFAULT: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo',
  OPTIONS: [
    { value: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo', label: 'Llama 3.1 70B Turbo' },
    { value: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', label: 'Llama 3.1 8B Turbo' },
    { value: 'meta-llama/Meta-Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B Turbo' },
    { value: 'Qwen/Qwen2.5-Coder-32B-Instruct', label: 'Qwen 2.5 Coder 32B' },
    { value: 'mistralai/Mixtral-8x7B-Instruct-v0.1', label: 'Mixtral 8x7B' },
    { value: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3' },
  ],
};

export const MISTRAL_MODELS = {
  DEFAULT: 'mistral-large-latest',
  OPTIONS: [
    { value: 'mistral-large-latest', label: 'Mistral Large' },
    { value: 'mistral-small-latest', label: 'Mistral Small' },
    { value: 'codestral-latest', label: 'Codestral' },
    { value: 'open-mistral-nemo', label: 'Mistral Nemo' },
    { value: 'open-codestral-mamba', label: 'Codestral Mamba' },
  ],
};

export const FIREWORKS_MODELS = {
  DEFAULT: 'accounts/fireworks/models/llama-v3p1-70b-instruct',
  OPTIONS: [
    { value: 'accounts/fireworks/models/llama-v3p1-70b-instruct', label: 'Llama 3.1 70B' },
    { value: 'accounts/fireworks/models/llama-v3p1-8b-instruct', label: 'Llama 3.1 8B' },
    { value: 'accounts/fireworks/models/qwen2p5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B' },
    { value: 'accounts/fireworks/models/deepseek-v3', label: 'DeepSeek V3' },
  ],
};

export const LMSTUDIO_MODELS = {
  DEFAULT: 'local-model',
  OPTIONS: [
    { value: 'local-model', label: 'Active LM Studio model' },
    { value: 'custom', label: 'Custom (enter model ID)' },
  ],
};

export const OPENAI_COMPAT_MODELS = {
  DEFAULT: 'custom-model',
  OPTIONS: [
    { value: 'custom-model', label: 'Custom model name' },
  ],
};
