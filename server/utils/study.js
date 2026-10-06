/**
 * server/utils/study.js
 * ─────────────────────
 * One read-only view of a project's study, assembled from the files the
 * other parts already write — nothing here is a second copy of state:
 *   workflow_brief.json          scope and workflow card
 *   .hydroclaw/plan.json         current plan (tools chosen per step)
 *   .hydroclaw/pipelines/*.json  pipeline runs (hydro-swarm)
 *   .hydroclaw/runs/*.json       one provenance record per skill run
 *   .hydroclaw/decisions.jsonl   analysis decisions (record_decision)
 *   Figures/, Analysis/outputs/  figures
 *   Reporting/paper/             manuscript files
 */
import { promises as fs } from 'fs';
import path from 'path';
import { readBrief } from './scope.js';
import { readPlan, planSummary } from './planner.js';
import { isSwarmLive } from '../routes/hydro-swarm.js';
import { usageSummary } from './usage.js';
import { listDatasets, describeDatasets } from './datasets.js';
import { listSkills } from './skillRunner.js';

const FIGURE_EXT = new Set(['.png', '.svg', '.jpg', '.jpeg']);
const MAX_RUNS = 200;

async function readJsonDir(dir) {
  const files = (await fs.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
  const out = [];
  for (const f of files) {
    try { out.push({ file: f, data: JSON.parse(await fs.readFile(path.join(dir, f), 'utf8')) }); } catch {}
  }
  return out;
}

async function walk(dir, root, depth = 0, acc = []) {
  if (depth > 3) return acc;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, root, depth + 1, acc);
    else if (FIGURE_EXT.has(path.extname(e.name).toLowerCase())) {
      const st = await fs.stat(p).catch(() => null);
      acc.push({ path: path.relative(root, p).replace(/\\/g, '/'), modified: st?.mtime?.toISOString() || null });
    }
  }
  return acc;
}

export async function recordDecision(projectPath, { what, why, step }) {
  const dir = path.join(projectPath, '.hydroclaw');
  await fs.mkdir(dir, { recursive: true });
  const entry = { at: new Date().toISOString(), what: String(what).slice(0, 2000), why: why ? String(why).slice(0, 4000) : null, step: step || null };
  await fs.appendFile(path.join(dir, 'decisions.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

function compactRun({ file, data: r }) {
  const res = r.result || {};
  return {
    record: `.hydroclaw/runs/${file}`,
    skill: r.skill,
    runtime: r.runtime,
    runtimeVersion: r.runtimeVersion || null,
    method: r.method || null,
    methodId: res.method_id || null,
    script: res.script || null,
    packages: res.packages || null,
    capabilities: r.capabilities || [],
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    ok: r.exitCode === 0 && res.type !== 'error',
    error: res.type === 'error' ? res.message : null,
    outputs: Object.keys(r.outputs || {}),
    claims: res.claim_result || null,
    via: r.via,
  };
}

// ── Key results per step ─────────────────────────────────────────────────────
// Headline numbers for the Results stage, read from each step's own result
// (the same values the manuscript assembler reports).
const fmt = (v, digits = 3) => (typeof v === 'number'
  ? (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : Number(v.toPrecision(digits)).toString())
  : v == null ? '—' : String(v));

function keyResults(capability, r) {
  if (!r || typeof r !== 'object') return [];
  // Skills that report typed metrics ({name: {value, units}}) — every induced
  // skill does — are summarized generically.
  if (r.metrics && typeof r.metrics === 'object' && Object.keys(r.metrics).length) {
    return Object.entries(r.metrics).slice(0, 6).map(([k, m]) => {
      const v = m && typeof m === 'object' ? m.value : m;
      const units = m && typeof m === 'object' ? m.units : null;
      return { label: k.replace(/_/g, ' '), value: `${fmt(v)}${units ? ` ${units}` : ''}` };
    });
  }
  const cap = capability || '';
  if (cap === 'frequency.flood.annual') {
    const rp = (r.return_periods || []).find((x) => Number(x.return_period_yr) === 100);
    return [
      rp && { label: '100-yr flood', value: `${fmt(rp.flow_cfs)} cfs`, detail: `${r.confidence_pct || Math.round((r.confidence_level || 0.9) * 100)}% limits ${fmt(rp.ci_low_cfs)}–${fmt(rp.ci_high_cfs)}` },
      { label: 'Record', value: `${r.n_years} water years`, detail: r.water_years ? `${r.water_years[0]}–${r.water_years[1]}` : null },
      { label: 'Model', value: r.distribution_name || r.method || 'LP3', detail: r.goodness_of_fit ? `AD bootstrap p = ${fmt(r.goodness_of_fit.bootstrap_pvalue)}` : null },
    ].filter(Boolean);
  }
  if (cap === 'trend.monotonic') {
    const m = r.modified_mann_kendall || {};
    return [
      { label: 'Trend', value: (m.trend || 'no_trend').replace(/_/g, ' '), detail: `p = ${fmt(m.p_value)} (Hamed-Rao)` },
      { label: 'Sen slope', value: `${fmt(r.sens_slope?.slope_per_decade)}`, detail: r.sens_slope?.units || null },
      { label: 'Change point', value: r.pettitt_change_point?.significant ? r.pettitt_change_point.date : 'none', detail: `Pettitt p = ${fmt(r.pettitt_change_point?.p_value)}` },
    ];
  }
  if (cap.startsWith('drought.index')) {
    const s = r.summary || r.latest || {};
    return Object.entries(s).slice(0, 4).map(([k, v]) => ({
      label: k.replace('_', '-'),
      value: fmt(v.latest ?? v.value),
      detail: v.min != null ? `range ${fmt(v.min)} to ${fmt(v.max)}` : v.class || null,
    }));
  }
  if (cap === 'baseflow.separation') return [{ label: 'Baseflow index', value: fmt(r.bfi), detail: `${fmt(r.record_years)} years` }];
  if (cap === 'balance.catchment') {
    const m = r.mean_annual || {};
    return [
      { label: 'Precipitation', value: `${fmt(m.P_mm)} mm/yr` },
      { label: 'Streamflow', value: `${fmt(m.Q_mm)} mm/yr`, detail: `runoff ratio ${fmt(m.runoff_ratio)}` },
      { label: 'Residual', value: `${fmt(m.residual_mm)} mm/yr`, detail: r.residual_meaning || null },
    ];
  }
  if (cap.startsWith('fetch.')) {
    const d = r.daily || r.peaks || r;
    const span = d.start && d.end ? `${d.start} to ${d.end}` : d.water_years ? `${d.water_years[0]}–${d.water_years[1]}` : r.start ? `${r.start} to ${r.end}` : null;
    const size = d.n_days ? `${fmt(d.n_days)} days` : d.n_peaks ? `${d.n_peaks} peaks` : r.record_days ? `${fmt(r.record_days)} days` : null;
    return [{ label: 'Retrieved', value: size || 'done', detail: span }];
  }
  return [];
}

// ── Stages and next action ───────────────────────────────────────────────────
const STAGE_OF = (cap) => (cap?.startsWith('fetch.') ? 'data' : cap?.startsWith('figure.') ? 'results' : 'analysis');

function stepRuns(plan, pipeline) {
  const byId = Object.fromEntries((pipeline?.tasks || []).map((t) => [t.id, t]));
  return (plan?.steps || []).map((s) => ({ step: s, task: byId[s.id] || null }));
}

function stageStatus(items) {
  const active = items.filter(({ step }) => step.status !== 'skipped');
  if (!active.length) return 'empty';
  if (active.some(({ task }) => task?.status === 'running')) return 'running';
  if (active.some(({ task }) => task?.status === 'failed')) return 'attention';
  if (active.every(({ task }) => task?.status === 'complete')) return 'done';
  return 'todo';
}

function nextAction({ scope, plan, latest, manuscript, review }) {
  if (!scope?.studyArea?.type && !scope?.domains?.length) return { stage: 'scope', text: 'Define the study area and period.', prompt: 'Help me define the scope of this study: ask me in one message for the study area, period and any data I already have, then record it with set_scope.' };
  if (!scope.confirmed) return { stage: 'scope', text: 'Confirm the scope so the plan can be built.', prompt: 'Review the scope in workflow_brief.json with me and confirm it with set_scope.' };
  if (!plan) return { stage: 'analysis', text: 'Build the analysis plan.', prompt: 'Build the analysis plan for this study with plan_study and show me the plan table.' };
  if (plan.holes?.length) {
    const h = plan.holes;
    return { stage: 'analysis', text: `${h.length} capabilit${h.length > 1 ? 'ies are' : 'y is'} missing: ${h.map((x) => x.capability).join(', ')}.`,
      prompt: `The plan is missing ${h.map((x) => x.capability).join(', ')}. ${h.some((x) => x.candidates.length) ? 'Candidate functions were found in registered sources; ' : ''}induce skills for them from the source I point to (register_source, inspect_source, register_skills, validate_skill), or use run_method with an established package, then re-plan. Keep within the induction budget.` };
  }
  if (plan.status !== 'ready') return { stage: 'analysis', text: `The plan is ${plan.status.replace(/_/g, ' ')}${plan.missingScope?.length ? `: needs ${plan.missingScope.join(', ')}` : ''}.`, prompt: 'The plan is not ready to run. Tell me what is blocking it and fix it with me.' };
  if (!latest) return { stage: 'analysis', text: 'Run the plan.', prompt: 'Run the confirmed plan with run_plan and report each step with its key numbers.' };
  if (latest.status === 'running') return { stage: 'analysis', text: 'The plan is running.', prompt: null };
  const failed = latest.tasks.filter((t) => t.status === 'failed');
  if (failed.length) return { stage: 'analysis', text: `${failed.length} step(s) failed: ${failed.map((t) => t.id).join(', ')}.`, prompt: `These plan steps failed: ${failed.map((t) => `${t.id} (${(t.error || '').slice(0, 160)})`).join('; ')}. Diagnose and fix them, then re-run.` };
  if (!manuscript) return { stage: 'manuscript', text: 'Results are in. Assemble the manuscript.', prompt: 'Summarize the results with their run records, then assemble the manuscript with hydro-assemble-manuscript.' };
  if (manuscript.openSlots.length) return { stage: 'manuscript', text: `Write the ${manuscript.openSlots.join(', ')}.`, prompt: `Write the open manuscript sections (${manuscript.openSlots.join(', ')}) in Reporting/paper/manuscript.qmd, citing verified papers, then re-assemble.` };
  if (!review) return { stage: 'manuscript', text: 'Review the manuscript.', prompt: 'Run hydro-paper-reviewer on the manuscript and list what must be fixed.' };
  if (!review.overallReady) return { stage: 'manuscript', text: 'Address the reviewer findings.', prompt: 'Address the findings in Reporting/paper/review_result.json, then review again.' };
  return { stage: 'manuscript', text: 'The manuscript is ready for submission checks.', prompt: null };
}

// ── tasks.json derived from the plan ─────────────────────────────────────────
// The Research Lab task list (.pipeline/tasks/tasks.json, read by the task
// pill and banner) is generated from the plan so there is one source of
// truth. A task list that wasn't generated here is kept as tasks.legacy.json.
const TASK_STATUS = { complete: 'done', running: 'in-progress', failed: 'review', skipped: 'deferred', pending: 'pending' };

async function syncTasks(projectPath, plan, steps, manuscript, review) {
  const file = path.join(projectPath, '.pipeline', 'tasks', 'tasks.json');
  const existing = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  if (existing && !existing.derivedFrom) {
    await fs.writeFile(path.join(path.dirname(file), 'tasks.legacy.json'), JSON.stringify(existing, null, 2)).catch(() => {});
  }
  const now = new Date().toISOString();
  const ids = new Map(steps.map(({ step }, i) => [step.id, i + 1]));
  const tasks = steps.map(({ step, task }, i) => ({
    id: i + 1,
    title: step.purpose || step.label,
    description: `${step.label} — ${step.chosen ? `${step.chosen.key} (${step.chosen.runtime})` : 'no tool selected'}`,
    status: step.status === 'skipped' ? 'deferred' : TASK_STATUS[task?.status] || 'pending',
    stage: STAGE_OF(step.capability) === 'data' ? 'dataAcquisition' : 'simulation',
    priority: step.optional ? 'low' : 'high',
    dependencies: (step.dependsOn || []).map((d) => ids.get(d)).filter(Boolean),
    taskType: STAGE_OF(step.capability) === 'data' ? 'exploration' : 'analysis',
    suggestedSkills: step.chosen ? [step.chosen.key] : [],
    planStep: step.id,
    nextActionPrompt: `Run plan step '${step.id}' (${step.purpose || step.label}) with run_plan, or fix it if it failed.`,
    createdAt: now,
    updatedAt: now,
  }));
  const n = tasks.length;
  const after = (k) => (k > 0 ? [k] : []);
  tasks.push(
    { id: n + 1, title: 'Assemble the manuscript from the run records', status: manuscript ? 'done' : 'pending', stage: 'reporting', priority: 'high', dependencies: tasks.filter((t) => t.priority === 'high').map((t) => t.id), taskType: 'writing', suggestedSkills: ['hydro-assemble-manuscript'], nextActionPrompt: 'Assemble the manuscript with hydro-assemble-manuscript.', createdAt: now, updatedAt: now },
    { id: n + 2, title: 'Write abstract, introduction, discussion and conclusions', status: manuscript && !manuscript.openSlots.length ? 'done' : 'pending', stage: 'reporting', priority: 'high', dependencies: after(n + 1), taskType: 'writing', suggestedSkills: ['hydro-paper-writing'], nextActionPrompt: 'Write the open manuscript sections in Reporting/paper/manuscript.qmd, citing verified papers.', createdAt: now, updatedAt: now },
    { id: n + 3, title: 'Review the manuscript against the run records', status: review?.overallReady ? 'done' : review ? 'review' : 'pending', stage: 'reporting', priority: 'high', dependencies: after(n + 2), taskType: 'writing', suggestedSkills: ['hydro-paper-reviewer'], nextActionPrompt: 'Run hydro-paper-reviewer and address its findings.', createdAt: now, updatedAt: now },
  );
  const next = { derivedFrom: '.hydroclaw/plan.json', master: { tasks } };
  const strip = (o) => JSON.stringify({ ...o, master: { tasks: (o?.master?.tasks || []).map(({ createdAt, updatedAt, ...t }) => t) } });
  if (existing && strip(existing) === strip(next)) return;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(next, null, 2));
}

export async function readStudy(projectPath) {
  const hc = path.join(projectPath, '.hydroclaw');
  const paperDir = path.join(projectPath, 'Reporting', 'paper');
  const [brief, plan, pipelines, runs, decisionsRaw, figures, paperFiles, qmd, review] = await Promise.all([
    readBrief(projectPath),
    readPlan(projectPath),
    readJsonDir(path.join(hc, 'pipelines')),
    readJsonDir(path.join(hc, 'runs')),
    fs.readFile(path.join(hc, 'decisions.jsonl'), 'utf8').catch(() => ''),
    Promise.all([walk(path.join(projectPath, 'Figures'), projectPath), walk(path.join(projectPath, 'Analysis', 'outputs'), projectPath)]),
    fs.readdir(paperDir).catch(() => []),
    fs.readFile(path.join(paperDir, 'manuscript.qmd'), 'utf8').catch(() => null),
    fs.readFile(path.join(paperDir, 'review_result.json'), 'utf8').then(JSON.parse).catch(() => null),
  ]);

  const decisions = decisionsRaw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const pipes = pipelines.map(({ data: p }) => ({
    swarmId: p.swarmId, objective: p.objective,
    status: p.status === 'running' && !isSwarmLive(p.swarmId) ? 'interrupted' : p.status,
    startedAt: p.startedAt, completedAt: p.completedAt, planFile: p.planFile || null,
    tasks: (p.tasks || []).map((t) => ({
      id: t.id, skill: t.skill, capability: t.capability, purpose: t.purpose, runtime: t.runtime,
      status: t.status === 'running' && p.status === 'running' && !isSwarmLive(p.swarmId) ? 'failed' : t.status,
      error: t.error, claims: t.claims, provenanceFile: t.provenanceFile,
      outputFile: t.output?.output_file || null, startedAt: t.startedAt, completedAt: t.completedAt,
      keyResults: t.status === 'complete' ? keyResults(t.capability, t.output) : [],
    })),
  })).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));

  // The pipeline that ran the current plan (the newest one started after the plan was built).
  const latest = plan ? pipes.find((p) => String(p.startedAt) >= String(plan.createdAt)) || null : pipes[0] || null;
  const steps = stepRuns(plan, latest);
  const openSlots = qmd ? [...qmd.matchAll(/<!-- SLOT:(\w+) -->\r?\n\s*\*\[/g)].map((m) => m[1]) : [];
  const manuscript = paperFiles.length ? { dir: 'Reporting/paper', files: paperFiles, openSlots, hasQmd: !!qmd } : null;
  const reviewInfo = review ? { overallReady: !!review.overallReady, summary: review.summary || null, issues: (review.issues || review.blockers || []).length } : null;

  const checks = (latest?.tasks || []).flatMap((t) => [
    ...(t.claims?.passed || []).map((c) => ({ step: t.id, check: c, passed: true })),
    ...(t.claims?.failed || []).map((c) => ({ step: t.id, check: c, passed: false })),
  ]);

  const stageItems = (name) => steps.filter(({ step }) => STAGE_OF(step.capability) === name);
  const scope = brief.scope || null;
  const stages = {
    scope: { status: scope?.confirmed ? 'done' : scope?.studyArea?.type || scope?.domains?.length ? 'attention' : 'todo' },
    data: { status: plan ? stageStatus(stageItems('data')) : 'todo' },
    analysis: { status: plan ? stageStatus(stageItems('analysis')) : 'todo' },
    results: { status: latest?.status === 'complete' ? 'done' : latest ? stageStatus(stageItems('results')) : 'todo' },
    manuscript: { status: reviewInfo?.overallReady ? 'done' : manuscript ? 'attention' : 'todo' },
  };

  if (plan) await syncTasks(projectPath, plan, steps, manuscript, reviewInfo).catch((e) => console.error('[study] task sync failed:', e.message));

  return {
    workflow: brief.workflowId ? { id: brief.workflowId, title: brief.title, description: brief.description, recipe: brief.recipe || null, datasets: brief.datasets || [] } : null,
    question: plan?.recipe?.question || null,
    scope,
    plan: plan ? { ...plan, summary: planSummary(plan) } : null,
    latestRun: latest,
    stages,
    nextAction: nextAction({ scope, plan, latest, manuscript, review: reviewInfo }),
    checks,
    pipelines: pipes,
    runs: runs.slice(-MAX_RUNS).map(compactRun).reverse(),
    decisions,
    figures: figures.flat().sort((a, b) => String(b.modified).localeCompare(String(a.modified))),
    manuscript,
    review: reviewInfo,
    usage: await usageSummary(projectPath).catch(() => null),
    datasets: describeDatasets(await listDatasets(projectPath).catch(() => [])),
    inducedSkills: (await listSkills(projectPath).catch(() => [])).filter((x) => x.scope !== 'core')
      .map((x) => ({ id: x.id, scope: x.scope, status: x.status, capabilities: x.capabilities, source: x.source ? { repo: x.source.repo, path: x.source.path, commit: x.source.commit, function: `${x.source.module}:${x.source.function}` } : null, validation: x.validation })),
  };
}
