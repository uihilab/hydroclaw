/**
 * server/routes/hydro-plan.js
 *
 * Planning layer between a research question and the pipeline executor:
 * what this machine can run, which tools implement each analysis capability
 * (ranked), the recipes HydroClaw knows, and a reviewable plan per project
 * that the user confirms before anything runs.
 *
 * GET  /api/hydro-plan/infra?refresh=1         Runtimes, document tools, credentials present
 * GET  /api/hydro-plan/containers              Container engines, saved choice, the graph's model images
 * GET  /api/hydro-plan/containers/jobs         Progress of background image fetches
 * PUT  /api/hydro-plan/containers/settings     { engine: auto|docker|podman|apptainer|singularity, gpu }
 * POST /api/hydro-plan/containers/stage        { image } fetch a graph image in the background
 * POST /api/hydro-plan/containers/remove       { image } remove a graph image from this machine
 * GET  /api/hydro-plan/capabilities?query=...  Ranked tool options per capability
 * GET  /api/hydro-plan/graph?capability=|dataset=   One capability or dataset of the method graph, with citations
 * GET  /api/hydro-plan/recipes                 Known analysis recipes
 * GET  /api/hydro-plan/questions?projectPath=  The study's questions;  POST to add one, PUT /questions/:id to change one
 * POST /api/hydro-plan/plan                    Build + save a question's plan  { projectPath, question?, recipeId | steps | goal, overrides?, skip? }
 * GET  /api/hydro-plan/plan?projectPath=&question=   A question's saved plan
 * POST /api/hydro-plan/run                     Launch a question's plan as a pipeline { projectPath, question?, maxWallTimeMin? }
 * GET  /api/hydro-plan/methods?capability=...  Established packages from compute/methods/catalog.json
 * GET  /api/hydro-plan/scope?projectPath=...   Study scope
 * PUT  /api/hydro-plan/scope                   Merge a scope update { projectPath, studyArea?, period?, variables?, confirm? }
 * POST /api/hydro-plan/decision                Record an analysis decision { projectPath, what, why, step? }
 * GET  /api/hydro-plan/study?projectPath=&question=   Everything about the study (questions, scope, runs, manuscript) with one question's plan and results
 * GET  /api/hydro-plan/usage?projectPath=...   Token use per study stage vs budget;  PUT /budget to change it
 * GET  /api/hydro-plan/downloads?projectPath=  Downloaded datasets (Data/<request>): size, files present, study total, the downloads choice
 * PUT  /api/hydro-plan/downloads              The study's choice { projectPath, downloads: 'keep' | 'remove_after_run' }
 * POST /api/hydro-plan/downloads/remove       Remove data files, keep each dataset.json { projectPath, folders: [...] | 'all' }
 * GET|POST /api/hydro-plan/datasets            Registered datasets (data the user already has)
 * GET|POST /api/hydro-plan/sources             Code sources for skill induction; GET /sources/:id to inspect the index
 * GET  /api/hydro-plan/retrieve?capability=|method=   Ranked candidate implementations (curation.js)
 * GET  /api/hydro-plan/apps?query=  /apps/:slug       HydroApps catalog; a container listing adds its run settings
 * POST /api/hydro-plan/skills/register|validate|promote   Induced skills
 * GET|PUT /api/hydro-plan/references           Published values to reproduce
 * POST /api/hydro-plan/recipes/save            Save the current plan as a recipe
 */
import express from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import { getInfra } from '../utils/infra.js';
import { containersOverview, containerJobs, writeContainerSettings, graphImageOf, stageImage, removeImage } from '../utils/containers.js';
import { retrieveMethods } from '../utils/curation.js';
import { searchApps, getApp, getInputContract } from '../utils/hydroapps.js';
import { capabilityIndex, findTools } from '../utils/capabilities.js';
import { listRecipes, buildPlan, readPlan, writePlan, planSummary, toPipelineTasks, recipeForWorkflow, findData } from '../utils/planner.js';
import { readQuestions, addQuestion, updateQuestion, planFileOf, DEFAULT_QUESTION } from '../utils/questions.js';
import { buildProv, lineage } from '../utils/prov.js';
import { loadGraph, describeCapability, describeDataset, listGraphDatasets, connectivity, graphStats, lintGraph, graphIndex } from '../utils/graph.js';
import { launchSwarm } from './hydro-swarm.js';
import { loadAllNodes } from '../compute-node.js';
import { libraryEntries } from '../utils/methodLibrary.js';
import { listSkills } from '../utils/skillRunner.js';
import { describeNodes } from '../utils/remoteRun.js';
import { findSites } from '../utils/sites.js';
import { readBrief, updateScope } from '../utils/scope.js';
import { readStudy, readTasks, recordDecision } from '../utils/study.js';
import { setStage, usageSummary, setBudget, checkBudget } from '../utils/usage.js';
import { registerDataset, listDatasets, describeDatasets } from '../utils/datasets.js';
import { listDownloads, removeDownloads, setDownloadsSetting } from '../utils/downloads.js';
import { registerSource, listSources, inspectSource, registerSkills, validateSkill, promoteSkill, setReferences, getReferences } from '../utils/induction.js';
import { saveRecipe } from '../utils/planner.js';
import { proposeCapability } from '../utils/proposals.js';
import { readManuscript, writeSection, saveNote, approveSection } from '../utils/manuscript.js';
import { headroomStatus, writeHeadroomSettings, headroomProjectSavings } from '../utils/headroom.js';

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

// Settings → Environment → Containers. Fetch and remove accept only images the method graph lists.
router.get('/containers', async (req, res) => {
  try { res.json(await containersOverview()); } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/containers/jobs', (req, res) => {
  res.json(containerJobs());
});

router.put('/containers/settings', (req, res) => {
  try { res.json(writeContainerSettings(req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); }
});

// Settings → Environment → Context compression (Headroom).
router.get('/headroom', async (req, res) => {
  try { res.json(await headroomStatus()); } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/headroom', async (req, res) => {
  try { writeHeadroomSettings(req.body || {}); res.json(await headroomStatus()); } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post('/containers/stage', (req, res) => {
  const image = graphImageOf(req.body?.image);
  if (!image) return res.status(400).json({ error: 'Only images the method graph uses can be fetched' });
  res.json({ job: stageImage(image) });
});

router.post('/containers/remove', async (req, res) => {
  const image = graphImageOf(req.body?.image);
  if (!image) return res.status(400).json({ error: 'Only images the method graph uses can be removed' });
  try { res.json(await removeImage(image)); } catch (e) { res.status(409).json({ error: e.message }); }
});

router.get('/capabilities', async (req, res) => {
  const projectPath = req.query.projectPath || undefined;
  if (req.query.query) return res.json({ results: await findTools(req.query.query, { projectPath }) });
  const { index } = await capabilityIndex({ projectPath });
  res.json({ capabilities: Object.values(index) });
});

// Method graph: counts, connectivity, one capability, datasets.
// Every specific link between capabilities (a producer whose output names the variables a
// consumer's input names), for the overview map of the method graph browser. Inputs open on
// any variable are left out: nearly every series analysis takes them. Cached per loaded graph.
const linkCache = new WeakMap();
function capabilityLinks(graph) {
  if (!linkCache.has(graph)) {
    const links = [];
    for (const id of Object.keys(graph.capabilities)) {
      for (const to of describeCapability(graph, id)?.feedsAll || []) links.push({ from: id, to });
    }
    linkCache.set(graph, links);
  }
  return linkCache.get(graph);
}

// The whole graph for the map in the method graph browser: capabilities, their methods with
// the runtimes of their implementations, datasets with the capability that fetches them, and
// the specific links between capabilities. Compact, and cached per loaded graph.
const atlasCache = new WeakMap();
function graphAtlas(graph) {
  if (!atlasCache.has(graph)) {
    const caps = Object.values(graph.capabilities).map((c) => ({ id: c.id, label: c.label, domain: c.domain, family: c.family }));
    const methods = Object.values(graph.methods).map((m) => ({ id: m.id, label: m.label || m.id, capability: m.capability,
      impls: [...(m.implementations || []).map((i) => `${i.runtime}:${i.package}`), ...(m.skill ? [`skill:${m.skill}`] : [])] }));
    const datasets = Object.values(graph.datasets).map((d) => ({ id: d.id, label: d.label || d.id, fetch: d.fetch, domain: d.domain }));
    // Links into analyses that take any series (trend tests, bias adjustment, composites) are
    // too many to draw one by one, so they are counted per pair of domains.
    const dom = (id) => graph.capabilities[id]?.domain;
    const pairs = new Map();
    for (const id of Object.keys(graph.capabilities)) {
      for (const to of describeCapability(graph, id)?.feedsGeneric || []) {
        const a = dom(id), b = dom(to);
        if (!a || !b || a === b) continue;
        const key = [a, b].sort().join("|");
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
    }
    const generic = [...pairs].map(([key, count]) => ({ a: key.split("|")[0], b: key.split("|")[1], count }));
    atlasCache.set(graph, { capabilities: caps, methods, datasets, links: capabilityLinks(graph), generic });
  }
  return atlasCache.get(graph);
}

// What runs without agent-written code, per capability: library entries (a call spec through a
// generic caller, or a reviewed script) and runnable skills, with what each was tested on, and
// the capability's methods that have neither yet.
router.get('/runnable', async (req, res) => {
  try {
    const projectPath = req.query.projectPath || undefined;
    const graph = loadGraph({ projectPath });
    const [lib, skills] = await Promise.all([libraryEntries(), listSkills(projectPath)]);
    const by = new Map();
    const add = (cap, item) => { if (graph.capabilities[cap]) (by.get(cap) || by.set(cap, []).get(cap)).push(item); };
    for (const e of lib) {
      const methodId = e.id.split('@')[0];
      const m = graph.methods[e.id] || graph.methods[methodId];
      add(e.capability || m?.capability, {
        kind: e.call ? 'call' : 'script', id: e.id, method: m?.id || methodId, label: m?.label || methodId,
        runtime: e.runtime, packages: e.packages || [], target: e.call ? e.call.function : e.file, needs: e.needs || [],
        tested: e.tested || null, references: m?.references || [],
      });
    }
    for (const s of skills) {
      const v = s.validation;
      for (const cap of s.capabilities || []) add(cap, {
        kind: 'skill', id: s.id, method: s.method || null, label: s.name, description: s.description, runtime: s.runtime,
        packages: s.requiredRuntimePackages || [], target: s.id, needs: s.params?.required || [], scope: s.scope || 'core',
        tested: v ? [v.against && `against ${v.against}`, v.dataset, v.metric && v.value && `${v.metric} ${v.value}`, v.date].filter(Boolean).join('; ') : null,
        references: s.references || [],
      });
    }
    const capabilities = Object.values(graph.capabilities).map((c) => {
      const runnable = by.get(c.id) || [];
      const covered = new Set(runnable.map((r) => r.method).filter(Boolean));
      const methods = graph.methodsByCapability[c.id] || [];
      return { id: c.id, label: c.label, domain: c.domain, methods: methods.length, runnable,
        pending: methods.filter((m) => !covered.has(m.id) && !(m.skill && runnable.some((r) => r.kind === 'skill' && r.id === m.skill)) && !runnable.some((r) => r.id.split('@')[0] === m.id)).map((m) => ({ id: m.id, label: m.label || m.id })) };
    });
    res.json({ domains: Object.entries(graph.domains).map(([id, d]) => ({ id, label: d.label || id })), capabilities });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/graph', async (req, res) => {
  const graph = loadGraph({ projectPath: req.query.projectPath || undefined, refresh: req.query.refresh === '1' });
  if (req.query.capability) {
    const d = describeCapability(graph, req.query.capability);
    if (!d) return res.status(404).json({ error: `Unknown capability '${req.query.capability}'` });
    // What a plan step runs without agent-written code (the capability procedure's "Runs" lines).
    const [lib, skills] = await Promise.all([libraryEntries(), listSkills(req.query.projectPath || undefined)]);
    const methodIds = new Set(d.methods.map((m) => m.id));
    d.runs = [
      ...lib.filter((e) => e.capability === d.id || (!e.capability && methodIds.has(e.id.split('@')[0])))
        .map((e) => `${e.id.split('@')[0]}: ${e.call ? `package call ${e.call.function}` : `library script ${e.file}`}${e.tested ? ', tested' : ''}`),
      ...skills.filter((x) => (x.capabilities || []).includes(d.id)).map((x) => `skill ${x.id}${x.validation ? ', validated' : ''}`),
    ];
    return res.json(d);
  }
  if (req.query.dataset) {
    const d = describeDataset(graph, req.query.dataset);
    return d ? res.json(d) : res.status(404).json({ error: `Unknown dataset '${req.query.dataset}'` });
  }
  if (req.query.datasets) return res.json({ datasets: listGraphDatasets(graph, { detail: req.query.datasets === 'detail' }) });
  if (req.query.index) return res.json({ totals: graphStats(graph).totals, domains: graphIndex(graph) });
  if (req.query.links) return res.json({ links: capabilityLinks(graph) });
  if (req.query.atlas) return res.json(graphAtlas(graph));
  const conn = connectivity(graph);
  res.json({ ...graphStats(graph), reachable: conn.reachable.length, unreachable: conn.unreachable, lint: lintGraph(graph).errors.length });
});

// A capability the graph lacks, written to the project layer once it passes
// the lint and the contribution rules (dryRun: check only).
router.post('/graph/propose', async (req, res) => {
  const { projectPath, ...proposal } = req.body || {};
  // The user layer (every study on this instance) needs no project.
  const bad = proposal.layer === 'user' && !projectPath ? null : await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ ok: false, error: bad });
  try {
    const r = await proposeCapability(projectPath, proposal);
    res.status(r.ok || r.errors ? 200 : 400).json(r);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// The manuscript as sections, figures and review notes (Study → Manuscript).
router.get('/manuscript', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await readManuscript(req.query.projectPath));
});

router.put('/manuscript/section', async (req, res) => {
  const { projectPath, id, text } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await writeSection(projectPath, id, text));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// The author's go on a section; it lapses when the section's text changes.
router.put('/manuscript/approve', async (req, res) => {
  const { projectPath, id, approved } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await approveSection(projectPath, id, approved !== false));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/manuscript/notes', async (req, res) => {
  const { projectPath, ...note } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json({ notes: await saveNote(projectPath, note) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Provenance graph (W3C PROV-JSON), or the lineage of one output file.
router.get('/prov', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(req.query.file ? await lineage(req.query.projectPath, req.query.file) : await buildProv(req.query.projectPath));
});

router.get('/recipes', async (req, res) => {
  res.json({ recipes: await listRecipes(req.query.projectPath || undefined) });
});

// ── Questions ────────────────────────────────────────────────────────────────
router.get('/questions', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await readQuestions(req.query.projectPath));
});

router.post('/questions', async (req, res) => {
  const { projectPath, text, places, period, variables, active } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json({ question: await addQuestion(projectPath, { text, places, period, variables, active }), ...(await readQuestions(projectPath)) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/questions/:id', async (req, res) => {
  const { projectPath, ...patch } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json({ question: await updateQuestion(projectPath, req.params.id, patch), ...(await readQuestions(projectPath)) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/plan', async (req, res) => {
  const { projectPath, recipeId, steps, goal, goals, prefer, avoid, explore, edits, overrides, skip, checkData, title, question, compact } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    await setStage(projectPath, 'analysis', question);
    const plan = await buildPlan({ projectPath, recipeId, steps, goal, goals, prefer, avoid, explore, edits, overrides, skip, checkData: checkData !== false, title, question });
    await setStage(projectPath, 'analysis', plan.question?.id);
    // compact: the agent's copy of the summary (planSummary).
    res.json({ plan, summary: planSummary(plan, { compact: !!compact }), scriptBriefs: plan.scriptBriefs || null, planFile: planFileOf(plan.question?.id || DEFAULT_QUESTION), budget: await checkBudget(projectPath, plan.holes?.length ? 'induction' : 'analysis') });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/plan', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const plan = await readPlan(req.query.projectPath, req.query.question || undefined);
  if (!plan) return res.status(404).json({ error: 'No plan yet for this question' });
  res.json({ plan, summary: planSummary(plan) });
});

// Compute nodes a plan step can be placed on (no credentials).
router.get('/compute-nodes', async (req, res) => {
  try {
    res.json({ nodes: await describeNodes(await loadAllNodes()) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Placement: node (every step), placement {stepId | capability | '*': nodeId | 'local'} and
 * nodeOptions {stepId | '*': {partition, time, gpus, cpus, mem, account, pullLimitMb}} for Slurm.
 */
function placeTasks(tasks, { node, placement = {}, nodeOptions = {} }) {
  return tasks.map((t) => {
    const where = placement[t.id] ?? placement[t.capability] ?? placement['*'] ?? node ?? t.node ?? null;
    if (!where || where === 'local') return { ...t, node: undefined, nodeOptions: undefined };
    return { ...t, node: where, nodeOptions: { ...(t.nodeOptions || {}), ...(nodeOptions['*'] || {}), ...(nodeOptions[t.id] || {}) } };
  });
}

router.post('/run', async (req, res) => {
  // via: 'agent' from the MCP client (run_plan); the Study page sends none.
  const { projectPath, maxWallTimeMin, fresh, question, node, placement, nodeOptions, via } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const plan = await readPlan(projectPath, question);
  if (!plan) return res.status(404).json({ error: 'No plan to run. Build one first (POST /api/hydro-plan/plan).' });
  if (plan.status !== 'ready') {
    return res.status(409).json({ error: `Plan is '${plan.status}', not ready to run`, summary: planSummary(plan) });
  }
  try {
    const tasks = placeTasks(toPipelineTasks(plan), { node, placement: placement || {}, nodeOptions: nodeOptions || {} });
    const remote = tasks.some((t) => t.node);
    const run = await launchSwarm({
      objective: plan.title,
      projectPath,
      // Steps on a node may wait in a Slurm queue: allow a day unless the caller sets a limit.
      budget: { maxWorkers: 4, maxWallTimeMin: maxWallTimeMin || (remote ? 1440 : 60) },
      tasks: tasks.map((t) => (fresh ? { ...t, noCache: true } : t)),
      planFile: planFileOf(plan.question?.id || DEFAULT_QUESTION),
      questionId: plan.question?.id || DEFAULT_QUESTION,
      // The token says who is asking; via can only add 'agent', never remove it.
      startedBy: req.tokenScope === 'agent' || via === 'agent' ? 'agent' : 'page',
    });
    plan.runs =[...(plan.runs || []), { swarmId: run.swarmId, startedAt: new Date().toISOString() }];
    await writePlan(projectPath, plan);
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

// A study started from a workflow with a ready-made analysis (a recipe) gets
// its plan as soon as the scope is confirmed; there is nothing to choose.
async function planFromWorkflow(projectPath, { compact = false } = {}) {
  const brief = await readBrief(projectPath);
  // The workflow's current recipe wins over the one stored when the study started.
  const recipeId = (await recipeForWorkflow(brief.workflowId, projectPath)) || brief.recipe;
  if (!recipeId || (await readQuestions(projectPath)).questions.length > 1 || (await readPlan(projectPath))) return null;
  try {
    await setStage(projectPath, 'analysis');
    const plan = await buildPlan({ projectPath, recipeId });
    return { status: plan.status, title: plan.title, summary: planSummary(plan, { compact }), ...(compact && plan.scriptBriefs ? { scriptBriefs: plan.scriptBriefs } : {}) };
  } catch (err) {
    return { error: err.message };
  }
}

router.put('/scope', async (req, res) => {
  const { projectPath, studyArea, period, variables, confirm, compact } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    await setStage(projectPath, 'scope');
    const { datasets, domains, strata, units } = req.body;
    const out = await updateScope(projectPath, { studyArea, period, variables, confirm, datasets, domains, strata, units });
    if (confirm === true) out.plan = await planFromWorkflow(projectPath, { compact: !!compact });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/decision', async (req, res) => {
  const { projectPath, what, why, step, question } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  if (!what) return res.status(400).json({ error: 'what is required' });
  res.json(await recordDecision(projectPath, { what, why, step, question }));
});

router.get('/study', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  const study = await readStudy(req.query.projectPath, { question: req.query.question || undefined, predict: req.query.predict === '1' });
  // For the Study page only (get_study leaves it out): what Headroom saved on this study.
  if (study?.usage) study.usage.compression = await headroomProjectSavings(req.query.projectPath).catch(() => null);
  res.json(study);
});

// Whether the study's analysis is enough for a manuscript, a report, or is partial (server/utils/readiness.js).
router.get('/readiness', async (req, res) => {
  try {
    const bad = await checkProjectPath(req.query.projectPath);
    if (bad) return res.status(400).json({ error: bad });
    const study = await readStudy(req.query.projectPath);
    res.json(study.readiness || { level: 'partial', summary: 'The study has no questions yet.', questions: [] });
  } catch (error) {
    console.error('[ERROR] readiness:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// The study task list derived from the plan (.pipeline/tasks/tasks.json);
// readStudy re-derives it from the current plan and runs first.
router.get('/tasks', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  await readStudy(req.query.projectPath);
  res.json({ tasks: await readTasks(req.query.projectPath) });
});

// ── Downloaded data ──────────────────────────────────────────────────────────
router.get('/downloads', async (req, res) => {
  const bad = await checkProjectPath(req.query.projectPath);
  if (bad) return res.status(400).json({ error: bad });
  res.json(await listDownloads(req.query.projectPath));
});

router.put('/downloads', async (req, res) => {
  const { projectPath, downloads } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await setDownloadsSetting(projectPath, downloads));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/downloads/remove', async (req, res) => {
  const { projectPath, folders } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  if (folders !== 'all' && !Array.isArray(folders)) return res.status(400).json({ error: "folders must be a list of Data/<request> folders, or 'all'" });
  try {
    const out = await removeDownloads(projectPath, folders);
    res.json({ ...(await listDownloads(projectPath)), ...out });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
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

// Ranked candidate implementations for a graph node across registered sources
// (and HydroApps listings): server/utils/curation.js.
router.get('/retrieve', async (req, res) => {
  const { projectPath, capability, method, query, k, catalog } = req.query;
  try {
    res.json(await retrieveMethods({
      projectPath: projectPath || undefined, capability, method, query: query || '',
      sources: req.query.sources ? String(req.query.sources).split(',') : undefined,
      k: Math.min(Number(k) || 5, 15), catalog: catalog !== '0',
    }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// HydroApps catalog: search, or one listing with the settings a container run may change.
// Stations, gages and wells in an area (default: the study's area). Query: projectPath, types,
// bbox (west,south,east,north), point (lon,lat), radius_km, min_years, limit; lists are comma-separated.
router.get('/sites', async (req, res) => {
  const list = (v) => (v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : undefined);
  try {
    res.json(await findSites({
      projectPath: req.query.projectPath || undefined, types: list(req.query.types),
      bbox: list(req.query.bbox)?.map(Number), point: list(req.query.point)?.map(Number),
      radius_km: req.query.radius_km ? Number(req.query.radius_km) : undefined,
      min_years: req.query.min_years ? Number(req.query.min_years) : 0, limit: req.query.limit ? Number(req.query.limit) : 10,
    }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Data that can serve the study: per variable, datasets with whether they cover its area and period.
router.post('/data/find', async (req, res) => {
  try {
    const { projectPath, variables, query, question, includeUncovered, limit } = req.body || {};
    if (projectPath) { const bad = await checkProjectPath(projectPath); if (bad) return res.status(400).json({ error: bad }); }
    res.json(await findData(projectPath || null, { variables, query, question, includeUncovered: !!includeUncovered, limit: limit ? Number(limit) : undefined }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/apps', async (req, res) => {
  const found = await searchApps(String(req.query.query || ''), { type: req.query.type || undefined, limit: Math.min(Number(req.query.limit) || 8, 25) });
  if (found === null) return res.status(502).json({ error: 'HydroApps did not answer' });
  res.json({ listings: found });
});

router.get('/apps/:slug', async (req, res) => {
  try {
    const app = await getApp(req.params.slug);
    const contract = app?.latest?.type === 'CONTAINER' ? await getInputContract(req.params.slug).catch(() => null) : null;
    res.json({ app, ...(contract ? { settings: contract } : {}) });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

router.post('/sources', async (req, res) => {
  const { projectPath, url, path: localPath, package: pkg, hydroapp, ref, doi, id } = req.body || {};
  if (projectPath && !(await inductionGate(projectPath, res))) return;
  try {
    const { root, ...meta } = await registerSource({ url, path: localPath, package: pkg, hydroapp, ref, doi, id });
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
  const { projectPath, id, title, question, questionId, layer } = req.body || {};
  const bad = await checkProjectPath(projectPath);
  if (bad) return res.status(400).json({ error: bad });
  try {
    res.json(await saveRecipe(projectPath, { id, title, question, questionId, layer }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

