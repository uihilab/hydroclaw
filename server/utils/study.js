/**
 * server/utils/study.js
 * ─────────────────────
 * One read-only view of a project's study, assembled from the files the
 * other parts already write — nothing here is a second copy of state:
 *   workflow_brief.json          scope and workflow card
 *   .hydroclaw/questions.json    the study's questions (server/utils/questions.js)
 *   .hydroclaw/questions/<id>/plan.json   each question's plan (tools chosen per step)
 *   .hydroclaw/pipelines/*.json  pipeline runs (hydro-swarm)
 *   .hydroclaw/runs/*.json       one provenance record per skill run
 *   .hydroclaw/decisions.jsonl   analysis decisions (record_decision)
 *   Figures/, Analysis/<question>/  figures (Data/<dataset>/ holds the data)
 *   Reporting/paper/             manuscript files
 */
import { promises as fs } from 'fs';
import path from 'path';
import { readBrief } from './scope.js';
import { studyUnits } from './layout.js';

// Manuscript sections the agent drafts (on the user's request); the rest are the author's.
const AGENT_SECTIONS = ['data', 'methods', 'results'];
import { planSummary, recipeForWorkflow, toPipelineTasks } from './planner.js';
import { readQuestions, questionOfPipeline, planFileOf, DEFAULT_QUESTION } from './questions.js';
import { isSwarmLive, predictRuns } from '../routes/hydro-swarm.js';
import { usageSummary } from './usage.js';
import { listDatasets, describeDatasets } from './datasets.js';
import { listSkills } from './skillRunner.js';
import { assessReadiness } from './readiness.js';

const FIGURE_EXT = new Set(['.png', '.svg', '.jpg', '.jpeg', '.gif']);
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
      // <name>.figure.json beside a figure holds its data and source (interactive view, re-runs)
      const data = `${p.slice(0, -path.extname(p).length)}.figure.json`;
      const hasData = Boolean(await fs.stat(data).catch(() => null));
      acc.push({ path: path.relative(root, p).replace(/\\/g, '/'), modified: st?.mtime?.toISOString() || null,
        ...(hasData ? { data: path.relative(root, data).replace(/\\/g, '/') } : {}) });
    }
  }
  return acc;
}

export async function recordDecision(projectPath, { what, why, step, question }) {
  const dir = path.join(projectPath, '.hydroclaw');
  await fs.mkdir(dir, { recursive: true });
  const entry = { at: new Date().toISOString(), what: String(what).slice(0, 2000), why: why ? String(why).slice(0, 4000) : null, step: step || null, ...(question ? { question } : {}) };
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
    question: r.run?.questionId || null,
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
      rp && { label: '100-yr flood', value: `${fmt(rp.flow_cfs)} cfs`,
        detail: rp.ci_low_cfs != null && rp.ci_low_cfs !== '' && rp.ci_high_cfs != null && rp.ci_high_cfs !== ''
          ? `${r.confidence_pct || Math.round((r.confidence_level || 0.9) * 100)}% limits ${fmt(rp.ci_low_cfs)}–${fmt(rp.ci_high_cfs)}` : null },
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

// Labels and tool arguments that name the question only when the study has several.
const qLabel = (q, many) => (many && q ? `${q.id.toUpperCase()}: ` : '');
const qArg = (q, many) => (many && q ? ` (question: "${q.id}")` : '');
const qName = (q, many) => (many && q ? `question ${q.id} ("${q.text}")` : 'this study');

// A workflow without a recipe is a description; the agent composes its plan
// from the method graph using the card's description, datasets and outputs.
const workflowPrompt = (wf, q, many) => `Build the analysis plan for ${qName(q, many)}, which follows the "${wf.title}" workflow: ${wf.description || ''}`
  + `${wf.datasets?.length ? ` Datasets: ${wf.datasets.join(', ')}.` : ''}${wf.outputs?.length ? ` Expected outputs: ${wf.outputs.join(', ')}.` : ''}`
  + ` It has no ready-made recipe, so compose the plan from the method graph (find_tools for each part, then plan_study with a goal or steps, forEach over the datasets it compares)${qArg(q, many)}.`
  + ' Tell me which parts have no tool yet, and show me the plan table.';

/** What one question needs next, or null once its results are in. */
function questionAction({ q, plan, latest }, many, done, workflow) {
  const label = qLabel(q, many);
  const arg = qArg(q, many);
  // The study's workflow describes its first question.
  const wf = !plan && workflow && (!many || q?.id === DEFAULT_QUESTION) ? workflow : null;
  if (wf?.recipe) return { stage: 'analysis', text: `${label}Build the plan of the ${wf.title} workflow.`, prompt: `Build the analysis plan for ${qName(q, many)} with plan_study (recipe_id: "${wf.recipe}")${arg} and show me the plan table.` };
  if (wf) return { stage: 'analysis', text: `${label}The ${wf.title} workflow has no ready-made plan; the agent composes one from the method graph.`, prompt: workflowPrompt(wf, q, many) };
  if (!plan) return { stage: 'analysis', text: `${label}Build the analysis plan.`, prompt: `Build the analysis plan for ${qName(q, many)} with plan_study${arg} and show me the plan table.` };
  if (plan.holes?.length) {
    const h = plan.holes;
    return { stage: 'analysis', text: `${label}${h.length} capabilit${h.length > 1 ? 'ies are' : 'y is'} missing: ${h.map((x) => x.capability).join(', ')}.`,
      prompt: `The plan for ${qName(q, many)} is missing ${h.map((x) => x.capability).join(', ')}. ${h.some((x) => x.candidates.length) ? 'Candidate functions were found in registered sources; ' : ''}induce skills for them from the source I point to (register_source, inspect_source, register_skills, validate_skill), or use run_method with an established package, then re-plan${arg}. Keep within the induction budget.` };
  }
  if (plan.waitingOn?.length) {
    const up = plan.waitingOn.map((x) => x.toUpperCase()).join(', ');
    return plan.waitingOn.every((x) => done.has(x))
      ? { stage: 'analysis', text: `${label}${up} results are in; rebuild this plan to use them.`, prompt: `Rebuild the plan for ${qName(q, many)} with plan_study${arg} now that ${up} has results, and show me the plan table.` }
      : { stage: 'analysis', text: `${label}Uses the results of ${up}; run ${up} first.`, prompt: null };
  }
  // Steps that use an established package wait for a short script from the agent.
  const blocked = plan.steps.filter((s) => !['ready', 'skipped'].includes(s.status));
  if (plan.status === 'blocked' && blocked.length && blocked.every((s) => s.status === 'needs_script')) {
    return { stage: 'analysis', text: `${label}${blocked.length} step${blocked.length > 1 ? 's use' : ' uses'} an established package; the agent writes ${blocked.length > 1 ? 'their scripts' : 'its script'}.`,
      prompt: `In the plan for ${qName(q, many)}, these steps use an established package and need a short script: ${blocked.map((s) => `${s.id} (${s.chosen?.methodId})`).join(', ')}. Write each from the method's snippet and the step's purpose (report output_file and the columns the purpose names), pass them to plan_study${arg} as overrides {step: {method, script}}, then show me the plan table.` };
  }
  if (plan.status !== 'ready') return { stage: 'analysis', text: `${label}The plan is ${plan.status.replace(/_/g, ' ')}${plan.missingScope?.length ? `: needs ${plan.missingScope.join(', ')}` : ''}.`, prompt: `The plan for ${qName(q, many)} is not ready to run. Tell me what is blocking it and fix it with me.` };
  if (!latest) return { stage: 'analysis', text: `${label}Run the plan.`, prompt: `Run the confirmed plan for ${qName(q, many)} with run_plan${arg} and report each step with its key numbers.` };
  if (latest.status === 'running') return { stage: 'analysis', text: `${label}The plan is running.`, prompt: null };
  const failed = latest.tasks.filter((t) => t.status === 'failed');
  if (failed.length) return { stage: 'analysis', text: `${label}${failed.length} step(s) failed: ${failed.map((t) => t.id).join(', ')}.`, prompt: `These plan steps of ${qName(q, many)} failed: ${failed.map((t) => `${t.id} (${(t.error || '').slice(0, 160)})`).join('; ')}. Diagnose and fix them, then re-run${arg}.` };
  return null;
}

/** A study area is set: one gage, point or region, lists of gages or tide gauges, or domains. */
const hasArea = (scope) => !!(scope?.studyArea?.type || scope?.studyArea?.sites?.length || scope?.studyArea?.stations?.length || scope?.domains?.length);

function nextAction({ scope, perQuestion, manuscript, review, workflow, readiness }) {
  if (!hasArea(scope)) return { stage: 'scope', text: 'Define the study area and period.', prompt: 'Help me define the scope of this study: ask me in one message for the study area, period and any data I already have, then record it with set_scope.' };
  if (!scope.confirmed) return { stage: 'scope', text: 'Confirm the scope so the plan can be built.', prompt: 'Review the scope in workflow_brief.json with me and confirm it with set_scope.' };
  if (!perQuestion.length) return questionAction({ q: null, plan: null, latest: null }, false, new Set(), workflow);
  const many = perQuestion.length > 1;
  const done = new Set(perQuestion.filter((x) => x.latest?.status === 'complete').map((x) => x.q.id));
  for (const x of perQuestion) {
    const a = questionAction(x, many, done, workflow);
    if (a) return { ...a, question: x.q.id };
  }
  const all = many ? 'All questions have results. ' : 'Results are in. ';
  // Results alone are not a paper: the readiness check says whether they are enough for one.
  if (!manuscript && readiness && readiness.level !== 'manuscript') {
    const n = readiness.questions.reduce((k, x) => k + x.gaps.length, 0);
    return { stage: 'analysis', readiness: readiness.level,
      text: `${all}${readiness.level === 'partial' ? 'They are partial' : 'They support a technical report, not yet a manuscript'}: ${n} gap${n === 1 ? '' : 's'} (check_readiness).`,
      prompt: 'Run check_readiness, close the gaps you can (each says how), and tell me which remain and why. Assemble the manuscript only when the study is ready, or as a report if I ask for one.' };
  }
  if (!manuscript) return { stage: 'manuscript', text: `${all}Assemble the facts sheet and manuscript.`, prompt: 'Assemble the manuscript with hydro-assemble-manuscript (it writes the facts sheet and lays out the sections), then stop.' };
  const toDraft = manuscript.openSlots.filter((s) => AGENT_SECTIONS.includes(s));
  if (toDraft.length) return { stage: 'manuscript', text: `Draft the ${toDraft.join(', ')} section${toDraft.length > 1 ? 's' : ''} from the facts sheet, one at a time, and approve each.`, prompt: null };
  // The facts changed under written sections (new results, a different readiness level): they may now claim what
  // the records no longer say, so they are read again before approval or review.
  const stale = manuscript.staleSlots || [];
  if (stale.length) {
    const s = stale.length > 1 ? 's' : '';
    return { stage: 'manuscript', text: `The results changed after the ${stale.join(', ')} section${s} ${stale.length > 1 ? 'were' : 'was'} written: update or confirm ${stale.length > 1 ? 'each' : 'it'}.`,
      prompt: `The facts changed after these sections were written: ${stale.join(', ')}. Read each against facts.md and update what no longer holds with write_section (save it unchanged if it still holds); ask me before rewriting my own sections.` };
  }
  const unapproved = AGENT_SECTIONS.filter((s) => !manuscript.approved.includes(s));
  if (unapproved.length) return { stage: 'manuscript', text: `Review and approve the ${unapproved.join(', ')} section${unapproved.length > 1 ? 's' : ''}.`, prompt: null };
  const yours = manuscript.openSlots.filter((s) => !AGENT_SECTIONS.includes(s));
  if (yours.length) return { stage: 'manuscript', text: `Write your sections: ${yours.join(', ')}.`, prompt: null };
  if (!review) return { stage: 'manuscript', text: 'Review the manuscript.', prompt: 'Run hydro-paper-reviewer on the manuscript and list what must be fixed.' };
  if (!review.overallReady) return { stage: 'manuscript', text: 'Address the reviewer findings.', prompt: 'Address the findings in Reporting/paper/review_result.json, then review again.' };
  return { stage: 'manuscript', text: 'The manuscript is ready for submission checks.', prompt: null };
}

/** A manuscript begun on an analysis that is not ready for one says so in every next step. */
function withReadinessNote(action, manuscript, readiness) {
  if (!action || !manuscript || !readiness || readiness.level === 'manuscript' || action.readiness) return action;
  const n = readiness.questions.reduce((k, x) => k + x.gaps.length, 0);
  return { ...action, readiness: readiness.level,
    text: `${action.text} Note: the analysis is ${readiness.level === 'partial' ? 'partial' : 'report-level'} (${n} gap${n === 1 ? '' : 's'}, check_readiness); the paper must not claim more than it supports.` };
}

// ── tasks.json derived from the plans ────────────────────────────────────────
// The study task list (.pipeline/tasks/tasks.json, read by the chat task
// pill and the Survey page via GET /api/hydro-plan/tasks) is generated from
// the questions' plans so there is one source of truth: each question's steps
// (titled "Q2 · …" when there are several), then the reporting chain once. A
// task list that wasn't generated here is kept as tasks.legacy.json.
const TASK_STATUS = { complete: 'done', running: 'in-progress', failed: 'review', skipped: 'deferred', pending: 'pending' };

async function syncTasks(projectPath, perQuestion, manuscript, review) {
  const file = path.join(projectPath, '.pipeline', 'tasks', 'tasks.json');
  const existing = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  if (existing && !existing.derivedFrom) {
    await fs.writeFile(path.join(path.dirname(file), 'tasks.legacy.json'), JSON.stringify(existing, null, 2)).catch(() => {});
  }
  const now = new Date().toISOString();
  const many = perQuestion.length > 1;
  const tasks = [];
  for (const { q, steps } of perQuestion) {
    const ids = new Map(steps.map(({ step }, i) => [step.id, tasks.length + i + 1]));
    const prefix = many ? `${q.id.toUpperCase()} · ` : '';
    steps.forEach(({ step, task }) => tasks.push({
      id: tasks.length + 1,
      title: `${prefix}${step.purpose || step.label}`,
      description: `${step.label} — ${step.chosen ? `${step.chosen.key} (${step.chosen.runtime})` : 'no tool selected'}`,
      status: step.status === 'skipped' ? 'deferred' : TASK_STATUS[task?.status] || 'pending',
      stage: STAGE_OF(step.capability) === 'data' ? 'dataAcquisition' : 'simulation',
      priority: step.optional ? 'low' : 'high',
      dependencies: (step.dependsOn || []).map((d) => ids.get(d)).filter(Boolean),
      taskType: STAGE_OF(step.capability) === 'data' ? 'exploration' : 'analysis',
      suggestedSkills: step.chosen ? [step.chosen.key] : [],
      planStep: step.id,
      ...(q ? { question: q.id } : {}),
      nextActionPrompt: `Run plan step '${step.id}' (${step.purpose || step.label}) with run_plan${qArg(q, many)}, or fix it if it failed.`,
      createdAt: now,
      updatedAt: now,
    }));
  }
  const n = tasks.length;
  const after = (k) => (k > 0 ? [k] : []);
  tasks.push(
    { id: n + 1, title: 'Assemble the manuscript from the run records', status: manuscript ? 'done' : 'pending', stage: 'reporting', priority: 'high', dependencies: tasks.filter((t) => t.priority === 'high').map((t) => t.id), taskType: 'writing', suggestedSkills: ['hydro-assemble-manuscript'], nextActionPrompt: 'Assemble the manuscript with hydro-assemble-manuscript.', createdAt: now, updatedAt: now },
    { id: n + 2, title: 'Draft study area and data, methods and results; the author approves each', status: manuscript && AGENT_SECTIONS.every((s) => manuscript.approved.includes(s)) ? 'done' : 'pending', stage: 'reporting', priority: 'high', dependencies: after(n + 1), taskType: 'writing', suggestedSkills: ['hydro-paper-writing'], nextActionPrompt: null, createdAt: now, updatedAt: now },
    { id: n + 3, title: 'Review the manuscript against the run records', status: review?.overallReady ? 'done' : review ? 'review' : 'pending', stage: 'reporting', priority: 'high', dependencies: after(n + 2), taskType: 'writing', suggestedSkills: ['hydro-paper-reviewer'], nextActionPrompt: 'Run hydro-paper-reviewer and address its findings.', createdAt: now, updatedAt: now },
  );
  const next = { derivedFrom: '.hydroclaw/questions.json', master: { tasks } };
  const strip = (o) => JSON.stringify({ ...o, master: { tasks: (o?.master?.tasks || []).map(({ createdAt, updatedAt, ...t }) => t) } });
  if (existing && strip(existing) === strip(next)) return;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(next, null, 2));
}

export async function readTasks(projectPath) {
  const d = await fs.readFile(path.join(projectPath, '.pipeline', 'tasks', 'tasks.json'), 'utf8').then(JSON.parse).catch(() => null);
  return d?.master?.tasks || [];
}

/**
 * The study with one question in detail (`question`, else the active one):
 * its plan, latest run, steps, checks and stages; every question in summary.
 * predict (the Study page): also what the next run would do with each step
 * (nextRun), while nothing runs; it reads the step scripts and inputs.
 */
export async function readStudy(projectPath, { question, predict = false } = {}) {
  const hc = path.join(projectPath, '.hydroclaw');
  const paperDir = path.join(projectPath, 'Reporting', 'paper');
  const { active, questions } = await readQuestions(projectPath);
  const [brief, plans, pipelines, runs, decisionsRaw, figures, paperFiles, qmd, review] = await Promise.all([
    readBrief(projectPath),
    Promise.all(questions.map((q) => fs.readFile(path.join(projectPath, planFileOf(q.id)), 'utf8').then(JSON.parse).catch(() => null))),
    readJsonDir(path.join(hc, 'pipelines')),
    readJsonDir(path.join(hc, 'runs')),
    fs.readFile(path.join(hc, 'decisions.jsonl'), 'utf8').catch(() => ''),
    Promise.all([walk(path.join(projectPath, 'Figures'), projectPath), walk(path.join(projectPath, 'Analysis'), projectPath)]),
    fs.readdir(paperDir).catch(() => []),
    fs.readFile(path.join(paperDir, 'manuscript.qmd'), 'utf8').catch(() => null),
    fs.readFile(path.join(paperDir, 'review_result.json'), 'utf8').then(JSON.parse).catch(() => null),
  ]);

  const decisions = decisionsRaw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const pipes = pipelines.map(({ data: p }) => ({
    swarmId: p.swarmId, objective: p.objective, questionId: questionOfPipeline(p),
    status: p.status === 'running' && !isSwarmLive(p.swarmId) ? 'interrupted' : p.status,
    startedAt: p.startedAt, completedAt: p.completedAt, planFile: p.planFile || null, startedBy: p.startedBy || null,
    tasks: (p.tasks || []).map((t) => ({
      id: t.id, skill: t.skill, capability: t.capability, purpose: t.purpose, runtime: t.runtime,
      status: t.status === 'running' && p.status === 'running' && !isSwarmLive(p.swarmId) ? 'failed' : t.status,
      cached: !!t.cached, error: t.error, claims: t.claims, provenanceFile: t.provenanceFile,
      outputFile: t.output?.output_file || null, startedAt: t.startedAt, completedAt: t.completedAt,
      keyResults: t.status === 'complete' ? keyResults(t.capability, t.output) : [],
    })),
  })).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));

  // Each question's latest run: the newest pipeline of that question started after its plan was built.
  const perQuestion = questions.map((q, i) => {
    const plan = plans[i];
    const own = pipes.filter((p) => p.questionId === q.id);
    const latest = plan ? own.find((p) => String(p.startedAt) >= String(plan.createdAt)) || null : own[0] || null;
    return { q, plan, latest, steps: stepRuns(plan, latest) };
  });
  const selectedId = questions.some((q) => q.id === question) ? question : active || questions[0]?.id || null;
  const sel = perQuestion.find((x) => x.q.id === selectedId)
    || { q: null, plan: null, latest: pipes[0] || null, steps: [] };
  const { plan, latest, steps } = sel;

  // The next run of a ready plan, step by step, bound with each step's last result from any run of the question.
  let nextRun = null;
  if (predict && plan?.status === 'ready' && latest?.status !== 'running') {
    const lastResults = {};
    for (const { data: p } of pipelines.filter(({ data }) => questionOfPipeline(data) === sel.q?.id)
      .sort((a, b) => String(a.data.startedAt).localeCompare(String(b.data.startedAt)))) {
      for (const t of p.tasks || []) if (t.status === 'complete' && t.output) lastResults[t.id] = t.output;
    }
    nextRun = await predictRuns(projectPath, toPipelineTasks(plan), lastResults).catch(() => null);
  }

  const openSlots = qmd ? [...qmd.matchAll(/<!-- SLOT:(\w+) -->\r?\n\s*\*\[/g)].map((m) => m[1]) : [];
  const paperJson = (f) => fs.readFile(path.join(projectPath, 'Reporting', 'paper', f), 'utf8').then(JSON.parse).catch(() => ({}));
  const approvals = await paperJson('sections.json');
  // Sections written against facts that have changed since (manuscript.js: written.json against facts.json's stamp)
  const factsStamp = qmd ? (await paperJson('facts.json')).stamp : null;
  const staleSlots = factsStamp ? Object.entries((await paperJson('written.json')).sections || {})
    .filter(([id, s]) => s !== factsStamp && !openSlots.includes(id)).map(([id]) => id) : [];
  const manuscript = paperFiles.length ? { dir: 'Reporting/paper', files: paperFiles, openSlots, staleSlots, approved: Object.keys(approvals), hasQmd: !!qmd } : null;
  const reviewInfo = review ? { overallReady: !!review.overallReady, summary: review.summary || null, issues: (review.issues || review.blockers || []).length } : null;

  const checks = (latest?.tasks || []).flatMap((t) => [
    ...(t.claims?.passed || []).map((c) => ({ step: t.id, check: c, passed: true })),
    ...(t.claims?.failed || []).map((c) => ({ step: t.id, check: c, passed: false })),
  ]);

  const stagesOf = (x) => {
    const items = (name) => x.steps.filter(({ step }) => STAGE_OF(step.capability) === name);
    return {
      data: x.plan ? stageStatus(items('data')) : 'todo',
      analysis: x.plan ? stageStatus(items('analysis')) : 'todo',
      results: x.latest?.status === 'complete' ? 'done' : x.latest ? stageStatus(items('results')) : 'todo',
    };
  };
  // unitsUsed: the choice, or the default for where the study is.
  const scope = brief.scope ? { ...brief.scope, unitsUsed: studyUnits(brief.scope) } : null;
  const own = stagesOf(sel);
  const stages = {
    scope: { status: scope?.confirmed ? 'done' : hasArea(scope) ? 'attention' : 'todo' },
    data: { status: own.data },
    analysis: { status: own.analysis },
    results: { status: own.results },
    manuscript: { status: reviewInfo?.overallReady ? 'done' : manuscript ? 'attention' : 'todo' },
  };

  if (perQuestion.some((x) => x.plan)) await syncTasks(projectPath, perQuestion.filter((x) => x.plan), manuscript, reviewInfo).catch((e) => console.error('[study] task sync failed:', e.message));

  // A question's figures are in Analysis/<id>/ (older studies: Figures/<id>/ or
  // Analysis/outputs/<id>/); figures outside a question folder are q1's.
  const many = questions.length > 1;
  const figureList = figures.flat().sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
  const figureQuestion = (p) => (p.match(/^(?:Figures|Analysis\/outputs|Analysis)\/(q[0-9]+)\//)?.[1]) || DEFAULT_QUESTION;
  const usage = await usageSummary(projectPath).catch(() => null);
  // Whether the analysis is enough for a manuscript, a report, or is still partial (server/utils/readiness.js).
  const readiness = perQuestion.length
    ? await assessReadiness({ projectPath, scope, title: brief.title, perQuestion }).catch((e) => { console.error('[study] readiness:', e.message); return null; })
    : null;
  // The manuscript assembler reads it: a study that is not ready becomes a labelled report, not a paper.
  if (readiness) await fs.writeFile(path.join(hc, 'readiness.json'), JSON.stringify(readiness, null, 1)).catch(() => {});
  const workflow = brief.workflowId ? { id: brief.workflowId, title: brief.title, description: brief.description, recipe: (await recipeForWorkflow(brief.workflowId, projectPath)) || brief.recipe || null, datasets: brief.datasets || [], outputs: brief.outputs || [] } : null;

  return {
    workflow,
    title: brief.title || null,
    question: sel.q?.text || plan?.recipe?.question || null,
    questions: perQuestion.map((x) => ({
      id: x.q.id, text: x.q.text, places: x.q.places, period: x.q.period, variables: x.q.variables,
      plan: x.plan ? { title: x.plan.title, status: x.plan.status, steps: x.plan.steps.length, waitingOn: x.plan.waitingOn || [], recipe: x.plan.recipe?.id || null, goal: x.plan.goal?.capability || null } : null,
      run: x.latest ? { status: x.latest.status, startedAt: x.latest.startedAt, completedAt: x.latest.completedAt || null } : null,
      stages: stagesOf(x),
      tokens: usage?.byQuestion?.[x.q.id] || 0,
    })),
    activeQuestion: active,
    selectedQuestion: sel.q?.id || null,
    scope,
    plan: plan ? { ...plan, summary: planSummary(plan) } : null,
    latestRun: latest,
    nextRun,
    stages,
    nextAction: withReadinessNote(nextAction({ scope, perQuestion, manuscript, review: reviewInfo, workflow, readiness }), manuscript, readiness),
    readiness,
    checks,
    pipelines: pipes,
    runs: runs.slice(-MAX_RUNS).map(compactRun).reverse(),
    decisions,
    figures: many && sel.q ? figureList.filter((f) => figureQuestion(f.path) === sel.q.id) : figureList,
    manuscript,
    review: reviewInfo,
    usage,
    datasets: describeDatasets(await listDatasets(projectPath).catch(() => [])),
    inducedSkills: (await listSkills(projectPath).catch(() => [])).filter((x) => x.scope !== 'core')
      .map((x) => ({ id: x.id, scope: x.scope, status: x.status, capabilities: x.capabilities, source: x.source ? { repo: x.source.repo, path: x.source.path, commit: x.source.commit, function: `${x.source.module}:${x.source.function}` } : null, validation: x.validation })),
  };
}
