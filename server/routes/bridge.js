/**
 * /api/bridge — the messaging bridge (Settings → Messaging) and the agent's
 * notify_user tool.
 *
 * GET  /         config (tokens masked), connection status, studies
 * PUT  /         save config and reconnect
 * POST /test     send a test message to every allow-listed user
 * POST /notify   {projectPath, message, files?} from the agent
 */
import express from 'express';
import { getProjects } from '../projects.js';
import { publicConfig, saveConfig, notify, sendTest } from '../bridge/index.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  const studies = (await getProjects(null).catch(() => [])).map((p) => ({ name: p.name, displayName: p.displayName || p.name }));
  res.json({ ...(await publicConfig()), studies });
});

router.put('/', async (req, res) => {
  try {
    res.json(await saveConfig(req.body || {}));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/test', async (_req, res) => {
  res.json(await sendTest());
});

router.post('/notify', async (req, res) => {
  const { projectPath, message, files } = req.body || {};
  if (!message) return res.status(400).json({ ok: false, error: 'message is required' });
  try {
    res.json(await notify({ projectPath, message, files: Array.isArray(files) ? files : [] }));
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

export default router;
