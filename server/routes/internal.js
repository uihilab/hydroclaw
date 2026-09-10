/**
 * server/routes/internal.js
 * ──────────────────────────
 * Internal, same-machine-only endpoints used by core/'s HydroClaw MCP server
 * (core/src/mcp_server.ts) — not meant to be called from the browser.
 *
 * POST /api/internal/classify
 *   Body: { provider: 'claude'|'codex'|'gemini', taskDescription, registry }
 *   Runs a single, tool-free, non-conversational turn (via ../utils/llmSingleTurn.js)
 *   through whichever provider is already configured in this app, asking it to
 *   classify a natural-language task against a skill registry. Returns { skill, params }.
 */

import express from 'express';
import { runSingleTurn } from '../utils/llmSingleTurn.js';

const router = express.Router();

const CLASSIFY_TIMEOUT_MS = 45000;

function buildClassifyPrompt(taskDescription, registry) {
  return `You are a routing classifier. Do not use any tools, do not explore files, do not ask questions.
Classify the user's task into exactly one of the following available compute skills:

${JSON.stringify(registry, null, 2)}

User task: "${taskDescription}"

Respond with ONLY a single JSON object, no other text, no markdown code fences:
{"skill": "<exact id of the best-matching skill, or \\"unknown\\" if none fit>", "params": {<parameters for that skill, extracted from the task>}}`;
}

function parseClassificationText(text) {
  if (!text) return { skill: 'unknown', params: {} };
  // Strip markdown code fences defensively in case a provider wraps its answer.
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const jsonText = jsonMatch ? jsonMatch[0] : cleaned;
  try {
    const parsed = JSON.parse(jsonText);
    return { skill: parsed.skill || 'unknown', params: parsed.params || {} };
  } catch (err) {
    console.error('[internal/classify] Failed to parse classification response as JSON:', err.message, '\nRaw text:', text);
    return { skill: 'unknown', params: {} };
  }
}

router.post('/classify', async (req, res) => {
  const { provider, taskDescription, registry } = req.body || {};

  if (!provider || !taskDescription || !Array.isArray(registry)) {
    return res.status(400).json({ error: 'provider, taskDescription, and registry (array) are required' });
  }

  const prompt = buildClassifyPrompt(taskDescription, registry);
  const cwd = process.cwd();

  try {
    const text = await runSingleTurn(provider, prompt, cwd, CLASSIFY_TIMEOUT_MS);
    const classification = parseClassificationText(text);
    res.json(classification);
  } catch (error) {
    console.error(`[internal/classify] Classification via '${provider}' failed:`, error.message);
    res.status(502).json({ error: error.message, skill: 'unknown', params: {} });
  }
});

export default router;
