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
 * GET  /api/hydro-plan/usage?projectPath=...   Token use per study stage vs budget;  PUT /budget to change it
 * GET|POST /api/hydro-plan/datasets            Registered datasets (data the user already has)
 * GET|POST /api/hydro-plan/sources             Code sources for skill induction; GET /sources/:id to inspect the index
 * POST /api/hydro-plan/skills/register|validate|promote   Induced skills
 * GET|PUT /api/hydro-plan/references           Published values to reproduce
 * POST /api/hydro-plan/recipes/save            Save the current plan as a recipe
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
import { setStage, usageSummary, setBudget, checkBudget } from '../utils/usage.js';
import { registerDataset, listDatasets, describeDatasets } from '../utils/datasets.js';
import { registerSource, listSources, inspectSource, registerSkills, validateSkill, promoteSkill, setReferences, getReferences } from '../utils/induction.js';
import { saveRecipe } from '../utils/planner.js';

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
  const projectPath = req.query.projectPath || undefined;
  if (req.query.query) return res.json({ results: await findTools(req.query.query, { projectPath }) });
  const { index } = await capabilityIndex({ projectPath });
  res.json({ capabilities: Object.values(index) });
});

router.get('/recipes', async (req, res) => {
  res.json({ recipes: await listRecipes(req.query.projectPath || undefined) });
});

router.post('/plan', async (req, res) => {
  const { projectPath, recipeId, steps, overrides, skip, checkData, title } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    await setStage(projectPath, 'analysis');
    const plan = await buildPlan({ projectPath, recipeId, steps, overrides, skip, checkData: checkData !== false, title });
    res.json({ plan, summary: planSummary(plan), budget: await checkBudget(projectPath, plan.holes?.length ? 'induction' : 'analysis') });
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
  const { projectPath, maxWallTimeMin, fresh } = req.body || {};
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
      tasks: toPipelineTasks(plan).map((t) => (fresh ? { ...t, noCache: true } : t)),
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
  const { index } = await capabilityIndex({ projectPath: req.query.projectPath || undefined });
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
    await setStage(projectPath, 'scope');
    const { datasets, domains, strata } = req.body;
    res.json(await updateScope(projectPath, { studyArea, period, variables, confirm, datasets, domains, strata }));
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

// ── Token budget ─────────────────────────────────────────────────────────────
router.get('/usage', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await usageSummary(req.query.projectPath));
});

router.put('/budget', async (req, res) => {
  const { projectPath, total, perStage } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await setBudget(projectPath, { ...(total != null ? { total } : {}), ...(perStage ? { perStage } : {}) }));
});

// ── Datasets the user already has ────────────────────────────────────────────
router.get('/datasets', async (req, res) => {
  res.json({ datasets: describeDatasets(await listDatasets(req.query.projectPath || undefined)) });
});

router.post('/datasets', async (req, res) => {
  const { projectPath, ...d } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    await setStage(projectPath, 'data');
    const entry = await registerDataset(projectPath, d);
    res.json({ dataset: describeDatasets([entry])[0], manifest: entry.manifest });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Skill induction ──────────────────────────────────────────────────────────
// Induction is where tokens go (the agent reads an index and writes a
// mapping), so these endpoints are attributed to the induction stage and
// refuse to start new work once its budget is spent.
async function inductionGate(projectPath, res) {
  await setStage(projectPath, 'induction');
  const b = await checkBudget(projectPath, 'induction');
  if (!b.ok) { res.status(429).json({ error: b.message, budgetExceeded: true }); return false; }
  return true;
}

router.get('/sources', async (req, res) => {
  res.json({ sources: (await listSources()).map(({ root, ...m }) => m) });
});

router.post('/sources', async (req, res) => {
  const { projectPath, url, path: localPath, ref, doi, id } = req.body || {};
  if (projectPath && !(await inductionGate(projectPath, res))) return;
  try {
    const { root, ...meta } = await registerSource({ url, path: localPath, ref, doi, id });
    res.json({ source: meta });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/sources/:id', async (req, res) => {
  try {
    res.json(await inspectSource(req.params.id, { module: req.query.module, query: req.query.query, page: Number(req.query.page || 0) }));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

router.post('/skills/register', async (req, res) => {
  const { projectPath, sourceId, skills } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  if (!(await inductionGate(projectPath, res))) return;
  try {
    res.json(await registerSkills(projectPath, sourceId, skills));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/skills/validate', async (req, res) => {
  const { projectPath, skillId, params, expect } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    await setStage(projectPath, 'induction');
    res.json(await validateSkill(projectPath, skillId, { params, expect }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/skills/promote', async (req, res) => {
  const { projectPath, skillId, force } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await promoteSkill(projectPath, skillId, { force: !!force }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/references', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json({ references: await getReferences(req.query.projectPath) });
});

router.put('/references', async (req, res) => {
  const { projectPath, references } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json({ references: await setReferences(projectPath, references) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/recipes/save', async (req, res) => {
  const { projectPath, id, title, question, layer } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await saveRecipe(projectPath, { id, title, question, layer }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

