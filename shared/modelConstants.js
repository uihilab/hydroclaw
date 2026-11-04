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
  // Re-verified live on 2026-09-10 against the installed Codex CLI (v0.153.1,
  // ChatGPT-account login) after every gpt-5.4* model started failing with
  // "not supported when using Codex with a ChatGPT account" — the CLI's own
  // live models_cache.json (~/.codex/models_cache.json, fetched from OpenAI
  // minutes before this check) shows the entire gpt-5.4-and-earlier lineup
  // has been retired: OpenAI shipped GPT-6 (gpt-6-astra) plus a gpt-5.5/5.6
  // refresh. Confirmed gpt-5.5 and gpt-6-astra both actually run under this
  // ChatGPT-account auth via a direct `codex exec` test; the 5.6 variants
  // returned no error either. The old gpt-5.4/5.3/5.2/5.1/o3/o4-mini options
  // are gone from OpenAI's own model list entirely, not just broken here.
  OPTIONS: [
    { value: 'gpt-6-astra', label: 'GPT-6 Astra' },
    { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna' },
    { value: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra' },
    { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna' },
    { value: 'gpt-5.5', label: 'GPT-5.5' },
  ],

  DEFAULT: 'gpt-6-astra'
};

/**
 * Gemini (Google) Models
 */
export const GEMINI_MODELS = {
  OPTIONS: [
    { value: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' },
    { value: 'gemini-4-argon-medium', label: 'Gemini 4 Argon (Medium)' },
    { value: 'gemini-4-argon-low', label: 'Gemini 4 Argon (Low)' },
    { value: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
    { value: 'gemini-3.8-flash-medium', label: 'Gemini 3.8 Flash (Medium)' },
    { value: 'gemini-3.8-flash-low', label: 'Gemini 3.8 Flash (Low)' }
  ],

  DEFAULT: 'gemini-3.8-flash-medium'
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
