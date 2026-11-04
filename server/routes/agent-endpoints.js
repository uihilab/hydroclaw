/**
 * /api/agent — model endpoints for HydroClaw's own agent loop.
 */
import express from 'express';
import {
  readEndpoints, saveEndpoint, deleteEndpoint, activateEndpoint, publicEndpoint, complete, ENDPOINT_DEFAULTS,
} from '../agent/endpoints.js';
import { readPrefs, savePrefs, signedIn, providerFor } from '../utils/agent-prefs.js';

const router = express.Router();

router.get('/endpoints', async (_req, res) => {
  const cfg = await readEndpoints();
  res.json({ active: cfg.active, endpoints: cfg.endpoints.map(publicEndpoint), defaults: ENDPOINT_DEFAULTS });
});

router.post('/endpoints', async (req, res) => {
  try {
    const ep = await saveEndpoint(req.body || {}, { activate: req.body?.activate !== false });
    res.json({ ok: true, endpoint: publicEndpoint(ep) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.delete('/endpoints/:id', async (req, res) => {
  await deleteEndpoint(req.params.id);
  res.json({ ok: true });
});

router.post('/endpoints/:id/activate', async (req, res) => {
  try {
    await activateEndpoint(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(404).json({ ok: false, error: e.message });
  }
});

// Chat models an OpenAI key can use: the key typed in Settings (not stored by
// this call), else the one saved with the "openai" endpoint.
router.post('/openai/models', async (req, res) => {
  const cfg = await readEndpoints();
  const saved = cfg.endpoints.find((e) => e.id === 'openai')?.headers?.Authorization;
  const auth = req.body?.apiKey ? `Bearer ${String(req.body.apiKey).trim()}` : saved;
  if (!auth) return res.status(400).json({ ok: false, error: 'Enter an API key first' });
  try {
    const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: auth }, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return res.json({ ok: false, error: d.error?.message || `OpenAI answered ${r.status}` });
    const chat = (d.data || []).map((m) => m.id)
      .filter((id) => /^(gpt-|o[0-9]|chatgpt-)/.test(id) && !/audio|realtime|transcribe|tts|image|search|embedding|instruct/.test(id))
      .sort();
    res.json({ ok: true, models: chat });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

// One short request to a saved endpoint, to check URL, model and response path.
router.post('/endpoints/:id/test', async (req, res) => {
  const cfg = await readEndpoints();
  const ep = cfg.endpoints.find((e) => e.id === req.params.id);
  if (!ep) return res.status(404).json({ ok: false, error: `No endpoint ${req.params.id}` });
  const t = Date.now();
  try {
    const { text, usage } = await complete(ep, { system: 'Answer briefly.', turns: [{ role: 'user', content: 'Reply with the single word: ok' }] }, AbortSignal.timeout(180000));
    res.json({ ok: true, reply: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, 200), seconds: (Date.now() - t) / 1000, usage });
  } catch (e) {
    res.json({ ok: false, error: e.message, seconds: (Date.now() - t) / 1000 });
  }
});

// The preferred provider (Settings → Agent), each study's own provider, and
// the one a new conversation in ?project= starts with.
router.get('/preferences', async (req, res) => {
  const [prefs, ready] = await Promise.all([readPrefs(), signedIn({ refresh: req.query.refresh === '1' })]);
  res.json({ ...prefs, ready, ...(await providerFor(String(req.query.project || ''))) });
});

// {preferred} or {project, provider}; null clears either.
router.put('/preferences', async (req, res) => {
  try {
    const prefs = await savePrefs(req.body || {});
    res.json({ ok: true, ...prefs, ...(await providerFor(String(req.body?.project || ''))) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

export default router;
