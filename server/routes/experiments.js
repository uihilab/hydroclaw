/**
 * /api/experiments — the Benchmark view: configuration, data download, task
 * checks, the run queue, results, and the summary figure.
 */
import express from 'express';
import fs from 'fs';
import { ARMS, CONDITIONS, loadTasks, enqueue, queueStatus, readResults, recoverLibrary, prepareAll } from '../experiments/runner.js';
import { getConfig, saveConfig, dataStatus, startDataDownload, summarize, makeFigure, figurePath } from '../experiments/platform.js';

const router = express.Router();
const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
};

router.get('/tasks', wrap(async () => {
  const tasks = await loadTasks();
  return {
    tasks: tasks.map(({ id, suite, workflow, title, difficulty, sites, reference }) => ({ id, suite, workflow: workflow || suite, title, difficulty, sites: sites?.length || 0, reference: reference.file })),
    arms: Object.keys(ARMS), conditions: CONDITIONS,
  };
}));

router.get('/config', wrap(() => getConfig()));
router.put('/config', wrap(async (req) => ({ ok: true, config: await saveConfig(req.body || {}) })));

// Checks every task's inputs and references and builds results-free repository copies.
router.post('/check', wrap(async () => ({ ok: true, tasks: await prepareAll() })));

router.get('/data', wrap(() => dataStatus()));
router.post('/data', wrap((req) => startDataDownload(req.body || {})));

router.post('/runs', wrap(async (req) => ({ ok: true, ...(await enqueue(req.body || {}, req.user?.id)) })));
router.get('/status', wrap(() => queueStatus()));
router.get('/results', wrap(async () => ({ results: await readResults() })));
router.get('/summary', wrap(async () => ({ rows: await summarize() })));
router.post('/figure', wrap(() => makeFigure()));
router.get('/figure.png', async (_req, res) => {
  const p = await figurePath();
  if (!fs.existsSync(p)) return res.status(404).end();
  res.sendFile(p);
});
router.post('/recover', wrap(async () => ({ restored: await recoverLibrary() })));

export default router;
