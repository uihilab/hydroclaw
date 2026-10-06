/**
 * server/routes/hydro-plan.js
 *
 * Planning layer between a research question and the pipeline executor:
 * what this machine can run, which tools implement each analysis capability
 * (ranked), the recipes HydroClaw knows, and a reviewable plan per project
 * that the user confirms before anything runs.
 *
 * GET  /api/hydro-plan/infra?refresh=1         Runtimes, document tools, credentials present
 * GET  /api/hydro-plan/capabilities?query=...  Ranked tool options per capability
 * GET  /api/hydro-plan/recipes                 Known analysis recipes
 * POST /api/hydro-plan/plan                    Build + save a plan  { projectPath, recipeId | steps, overrides?, skip? }
 * GET  /api/hydro-plan/plan?projectPath=...    Current saved plan
 * POST /api/hydro-plan/run                     Launch the saved plan as a pipeline { projectPath, maxWallTimeMin? }
 * GET  /api/hydro-plan/methods?capability=...  Established packages from compute/methods/catalog.json
 * GET  /api/hydro-plan/scope?projectPath=...   Study scope
 * PUT  /api/hydro-plan/scope                   Merge a scope update { projectPath, studyArea?, period?, variables?, confirm? }
 * POST /api/hydro-plan/decision                Record an analysis decision { projectPath, what, why, step? }
 * GET  /api/hydro-plan/study?projectPath=...   Everything about the study: scope, plan, pipelines, runs, decisions, figures
 */
import express from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import { getInfra } from '../utils/infra.js';
import { capabilityIndex, findTools } from '../utils/capabilities.js';
import { listRecipes, buildPlan, readPlan, planSummary, toPipelineTasks } from '../utils/planner.js';
import { launchSwarm } from './hydro-swarm.js';
import { readBrief, updateScope } from '../utils/scope.js';
import { readStudy, recordDecision } from '../utils/study.js';

const router = express.Router();

async function checkProjectPath(projectPath) {
  if (!projectPath || typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) {
    return 'projectPath (absolute path of the project folder) is required';
  }
  const stat = await fs.stat(projectPath).catch(() => null);
  return stat?.isDirectory() ? null : `Project folder not found: ${projectPath}`;
}

router.get('/infra', async (req, res) => {
  res.json(await getInfra({ refresh: req.query.refresh === '1' }));
});

router.get('/capabilities', async (req, res) => {
  if (req.query.query) return res.json({ results: await findTools(req.query.query) });
  const { index } = await capabilityIndex();
  res.json({ capabilities: Object.values(index) });
});

router.get('/recipes', async (req, res) => {
  res.json({ recipes: await listRecipes() });
});

router.post('/plan', async (req, res) => {
  const { projectPath, recipeId, steps, overrides, skip, checkData, title } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    const plan = await buildPlan({ projectPath, recipeId, steps, overrides, skip, checkData: checkData !== false, title });
    res.json({ plan, summary: planSummary(plan) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/plan', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const plan = await readPlan(req.query.projectPath);
  if (!plan) return res.status(404).json({ error: 'No plan yet for this project' });
  res.json({ plan, summary: planSummary(plan) });
});

router.post('/run', async (req, res) => {
  const { projectPath, maxWallTimeMin } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const plan = await readPlan(projectPath);
  if (!plan) return res.status(404).json({ error: 'No plan to run. Build one first (POST /api/hydro-plan/plan).' });
  if (plan.status !== 'ready') {
    return res.status(409).json({ error: `Plan is '${plan.status}', not ready to run`, summary: planSummary(plan) });
  }
  try {
    const run = await launchSwarm({
      objective: plan.title,
      projectPath,
      budget: { maxWorkers: 4, maxWallTimeMin: maxWallTimeMin || 60 },
      tasks: toPipelineTasks(plan),
      planFile: '.hydroclaw/plan.json',
    });
    plan.runs = [...(plan.runs || []), { swarmId: run.swarmId, startedAt: new Date().toISOString() }];
    await fs.writeFile(path.join(projectPath, '.hydroclaw', 'plan.json'), JSON.stringify(plan, null, 2));
    res.json(run);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/methods', async (req, res) => {
  const { index } = await capabilityIndex();
  const cap = req.query.capability;
  const entries = Object.values(index)
    .filter((c) => !cap || c.id === cap)
    .flatMap((c) => c.options.filter((o) => o.kind === 'package').map((o) => ({ capability: c.id, ...o })));
  res.json({ methods: entries });
});

router.get('/scope', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const brief = await readBrief(req.query.projectPath);
  res.json({ scope: brief.scope || null, workflow: { id: brief.workflowId || null, title: brief.title || null, recipe: brief.recipe || null, datasets: brief.datasets || [], datasetsStatus: brief.datasetsStatus || [] } });
});

router.put('/scope', async (req, res) => {
  const { projectPath, studyArea, period, variables, confirm } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await updateScope(projectPath, { studyArea, period, variables, confirm }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/decision', async (req, res) => {
  const { projectPath, what, why, step } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  if (!what) return res.status(400).json({ error: 'what is required' });
  res.json(await recordDecision(projectPath, { what, why, step }));
});

router.get('/study', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await readStudy(req.query.projectPath));
});

export default router;
