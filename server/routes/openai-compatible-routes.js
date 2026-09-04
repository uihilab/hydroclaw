import express from 'express';
import { queryOpenAICompatible, abortOpenAICompatSession, checkProviderHealth } from '../openai-compatible.js';

const router = express.Router();

// Health check for a provider's local or remote endpoint
// GET /api/openai-compat/health?provider=ollama&baseUrl=...
router.get('/health', async (req, res) => {
  const { provider, baseUrl } = req.query;
  const result = await checkProviderHealth(provider, baseUrl);
  res.json(result);
});

// GET /api/openai-compat/models?provider=ollama&baseUrl=...
router.get('/models', async (req, res) => {
  const { provider, baseUrl } = req.query;
  const result = await checkProviderHealth(provider, baseUrl);
  if (!result.available) {
    return res.status(503).json({ error: result.reason, models: [] });
  }
  res.json({ models: result.models || [] });
});

// POST /api/openai-compat/abort
router.post('/abort', (req, res) => {
  const { sessionId } = req.body;
  abortOpenAICompatSession(sessionId);
  res.json({ status: 'aborted' });
});

export default router;
