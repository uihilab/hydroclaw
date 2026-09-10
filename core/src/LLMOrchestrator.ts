export type Provider = 'claude' | 'codex' | 'gemini';

const SERVER_URL = process.env.HYDROCLAW_SERVER_URL || 'http://localhost:3001';
const INTERNAL_TOKEN = process.env.HYDROCLAW_INTERNAL_TOKEN || '';

/**
 * Classifies a natural-language task against a skill registry by delegating to
 * the main HydroClaw server's own provider integrations (Claude Code SDK /
 * Codex CLI / Gemini CLI) — see POST /api/internal/classify. This intentionally
 * does NOT talk to any provider's API directly: Claude and Gemini auth in this
 * app is CLI-OAuth-based, not a raw API key, so a second, parallel credential
 * path here would either fail or require the user to configure keys they don't
 * need for anything else. Reusing the app's existing per-provider plumbing
 * means classification always uses whichever provider/model the caller is
 * already authenticated with.
 */
export class LLMOrchestrator {
  public async classifyIntent(
    taskDescription: string,
    registry: any[],
    provider: Provider,
  ): Promise<{ skill: string; params: any }> {
    try {
      const res = await fetch(`${SERVER_URL}/api/internal/classify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(INTERNAL_TOKEN ? { Authorization: `Bearer ${INTERNAL_TOKEN}` } : {}),
        },
        body: JSON.stringify({ provider, taskDescription, registry }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.error('[LLMOrchestrator] Classification request failed:', res.status, body);
        return { skill: 'unknown', params: {} };
      }

      const data = await res.json();
      return { skill: data.skill || 'unknown', params: data.params || {} };
    } catch (e) {
      console.error('[LLMOrchestrator] Failed to reach classification endpoint', e);
      return { skill: 'unknown', params: {} };
    }
  }
}
