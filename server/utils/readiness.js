/**
 * server/utils/readiness.js
 * ─────────────────────────
 * Whether a study's analysis is enough for what it is about to become: a
 * manuscript, a technical report, or still a partial result. It is judged from
 * the study's own records and the method graph, the same way for every study:
 *
 *   answered     every planned step ran, for every place the plan fans out over,
 *                and the results came from the plan (re-runnable), not ad-hoc runs
 *   reported     each result has what its capability says must be reported
 *                (graph guidance.report); today that means uncertainty (confidence
 *                limits, intervals, standard errors) wherever the guidance asks for it
 *   assumptions  each assumption of the capability and its method was checked by one
 *                of the diagnostics the graph names for it (or, for a record-length
 *                assumption, the result reports enough values)
 *   validated    the method was checked against a reference (graph validation or a
 *                validated skill)
 *   compared     a replication compares its results with the published ones
 *   figures      each result has a figure
 *
 * Level: 'partial' while a question is unanswered; 'report' when the results stand
 * but a manuscript would overstate them; 'manuscript' when nothing is missing. Each
 * gap says what is missing and how to close it, so an agent can act on it.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { loadGraph } from './graph.js';

const LEVELS = ['partial', 'report', 'manuscript'];
const FIGURE_EXT = /\.(png|svg|jpe?g|pdf)$/i;
const UNCERTAINTY_ASKED = /confidence|uncertaint|interval|standard error|credible|prediction limit/i;
const UNCERTAINTY_KEY = /^(ci_|conf|lower|upper|uncert|se_|std_?err|stderr|interval|credible|.*_(lo|hi|low|high|lower|upper)(_|$))/i;
const REPLICATION = /replicat|reproduc/i;

const readJson = (f) => fs.readFile(f, 'utf8').then(JSON.parse).catch(() => null);
const groupOf = (id) => String(id).split('__')[0];
const baseMethod = (key) => String(key || '').split('@')[0];

/** Whether a step's result carries uncertainty: a numeric uncertainty field, or a filled ci/lower/upper column in its output table. */
async function hasUncertainty(projectPath, output) {
  if (!output || typeof output !== 'object') return false;
  let found = false;
  const walk = (v, key = '', depth = 0) => {
    if (found || depth > 5) return;
    if (typeof v === 'number' && UNCERTAINTY_KEY.test(key)) found = true;
    else if (Array.isArray(v)) v.slice(0, 50).forEach((x) => walk(x, key, depth + 1));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(output);
  if (found) return true;
  const file = output.output_file;
  if (typeof file !== 'string' || !/\.csv$/i.test(file)) return false;
  const text = await fs.readFile(path.isAbsolute(file) ? file : path.join(projectPath, file), 'utf8').catch(() => '');
  const [head, ...rows] = text.split(/\r?\n/).filter(Boolean);
  if (!head) return false;
  const cols = head.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const idx = cols.map((c, i) => (UNCERTAINTY_KEY.test(c) ? i : -1)).filter((i) => i >= 0);
  return idx.some((i) => rows.slice(0, 200).some((r) => {
    const v = r.split(',')[i];
    return v != null && v.trim() !== '' && Number.isFinite(Number(v));
  }));
}

/** How many values a result says it used (years, n, n_years …), or null. */
function valuesUsed(output) {
  for (const k of ['n_years', 'years', 'n', 'n_values', 'n_records', 'record_length']) {
    const v = output?.[k];
    if (typeof v === 'number') return v;
  }
  return null;
}

async function listFigures(dir, acc = [], depth = 0) {
  if (depth > 4) return acc;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await listFigures(p, acc, depth + 1);
    else if (FIGURE_EXT.test(e.name)) acc.push(p.replace(/\\/g, '/'));
  }
  return acc;
}

/** Steps whose results a paper reports: not data fetches, figures, maps or transforms. */
function isResultStep(step, graph) {
  const cap = String(step.capability || '');
  // assumption checks, looks at the data and study-level steps support results; they are not results themselves
  if (step.diagnostic || step.explore || step.standard) return false;
  if (!cap || /^(fetch|figure|map|transform|qaqc|data)\./.test(cap)) return false;
  return !!graph.capabilities[cap];
}

/**
 * The readiness of each question and of the study.
 * perQuestion: [{ q, plan, latest }] as readStudy builds it (latest: the question's newest pipeline summary).
 * Returns { level, questions: [{ id, level, gaps }], gaps, summary }.
 */
export async function assessReadiness({ projectPath, scope, title, perQuestion }) {
  const graph = loadGraph({ projectPath });
  const runsDir = path.join(projectPath, '.hydroclaw', 'runs');
  const runNames = (await fs.readdir(runsDir).catch(() => [])).filter((f) => f.endsWith('.json'));
  const adHoc = [];
  for (const f of runNames.slice(-400)) {
    const r = await readJson(path.join(runsDir, f));
    // reporting (manuscript assembly, review) is not analysis: it is not expected in the plan
    if (r && !r.run?.swarmId && r.exitCode === 0 && !/assemble-manuscript|paper|review|notify/.test(r.skill || '')) adHoc.push({ file: f, name: String(r.params?.name || r.skill || ''), skill: r.skill });
  }
  const figures = [
    ...(await listFigures(path.join(projectPath, 'Analysis'))),
    ...(await listFigures(path.join(projectPath, 'Figures'))),
  ];
  const sites = scope?.studyArea?.sites || scope?.studyArea?.stations || [];

  const out = [];
  for (const { q, plan, latest } of perQuestion) {
    const gaps = [];
    const gap = (check, level, what, fix) => gaps.push({ check, blocks: level, what, fix });
    const qText = `${q?.text || ''} ${title || ''}`;
    if (!plan) { gap('answered', 'partial', 'No analysis plan yet.', 'Build the plan with plan_study.'); out.push({ id: q?.id || null, level: 'partial', gaps }); continue; }
    const pipe = latest?.swarmId ? await readJson(path.join(projectPath, '.hydroclaw', 'pipelines', `${latest.swarmId}.json`)) : null;
    const tasks = Object.fromEntries((pipe?.tasks || []).map((t) => [t.id, t]));
    const steps = (plan.steps || []).filter((s) => s.status !== 'skipped');

    // answered: every step ran in the plan's latest run
    const notDone = steps.filter((s) => tasks[s.id]?.status !== 'complete');
    if (!latest) gap('answered', 'partial', 'The plan has not been run.', 'Run it with run_plan.');
    else if (notDone.length) {
      const groups = [...new Set(notDone.map((s) => groupOf(s.id)))];
      gap('answered', 'partial', `${notDone.length} of ${steps.length} planned steps did not complete in the latest run (${groups.slice(0, 6).join(', ')}${groups.length > 6 ? ', …' : ''}).`,
        'Fix the failing steps with plan_study edits and run the plan again; results made outside the plan do not count, since the study must re-run from its plan.');
    }
    if (notDone.length && adHoc.length) {
      // Examples: runs that look like results (tables, fits, comparisons) before inspections.
      const looksLikeResult = (a) => /table|quantile|fit|compar|assembl|result|estimate/i.test(a.name);
      const examples = [...adHoc.filter(looksLikeResult), ...adHoc.filter((a) => !looksLikeResult(a))].slice(0, 3).map((a) => a.name);
      gap('answered', 'partial', `${adHoc.length} run(s) happened outside the plan (e.g. ${examples.join(', ')}); results made that way are not re-run by the plan.`,
        'Put those steps in the plan (plan_study edits add) so the study re-runs end to end.');
    }

    // per result capability: coverage, uncertainty, assumptions, validation, figures
    const resultSteps = steps.filter((s) => isResultStep(s, graph));
    const byGroup = new Map();
    for (const s of resultSteps) byGroup.set(groupOf(s.id), [...(byGroup.get(groupOf(s.id)) || []), s]);
    if (!resultSteps.length) gap('answered', 'partial', 'The plan has no analysis step whose results a paper would report.', 'Plan the analysis the question asks for (find_tools, plan_study goal).');

    for (const [group, members] of byGroup) {
      const capId = members[0].capability;
      const cap = graph.capabilities[capId];
      const label = `${group} (${cap?.label || capId})`;
      const done = members.filter((s) => tasks[s.id]?.status === 'complete');
      if (members.length > 1 && sites.length > members.length) {
        gap('answered', 'partial', `${label} covers ${members.length} of the ${sites.length} places in scope.`, 'Fan the step out over every place (forEach) or narrow the scope with set_scope.');
      }
      const outputs = done.map((s) => tasks[s.id]?.output).filter(Boolean);

      const guidanceReport = [].concat(cap?.guidance?.report || []).join(' ');
      if (UNCERTAINTY_ASKED.test(guidanceReport) && outputs.length) {
        const flags = await Promise.all(outputs.map((o) => hasUncertainty(projectPath, o)));
        const missing = flags.filter((f) => !f).length;
        if (missing) {
          gap('reported', 'report', `${label}: ${missing} of ${outputs.length} results report no uncertainty, which the capability's reporting guidance asks for ("${guidanceReport.slice(0, 140)}…").`,
            'Use a method that computes it, or add the computation to the method; until then the study is a report, and its text must say the estimates have no stated uncertainty.');
        }
      }

      const methodKey = members[0].chosen?.methodId || members[0].chosen?.key;
      const method = (graph.methodsByCapability[capId] || []).find((m) => m.id === baseMethod(methodKey));
      const assumptions = [...new Set([...(cap?.assumptions || []), ...(method?.assumptions || [])])];
      for (const a of assumptions) {
        const tests = graph.assumptions[a]?.tests || [];
        const minLen = a.match(/^min_length_(\d+)$/);
        if (minLen && outputs.length && outputs.every((o) => (valuesUsed(o) ?? -1) >= Number(minLen[1]))) continue;
        const tested = steps.some((s) => tests.includes(s.capability) && tasks[s.id]?.status === 'complete');
        if (!tested) {
          gap('assumptions', 'report', `${label}: the assumption "${graph.assumptions[a]?.label || a}" was not checked${tests.length ? ` (diagnostics: ${tests.join(', ')})` : ''}.`,
            tests.length ? `Add a ${tests[0]} step on the same data (plan_study edits add, or a goal plan, which adds diagnostics) and run it.` : 'State how the assumption holds, with evidence, in the methods.');
        }
      }

      if (method && !(method.validation || []).length && !members[0].chosen?.validated) {
        gap('validated', 'report', `${label}: the method ${method.id} has no check against a reference implementation or published values.`, 'Validate it (validate_skill, or compare with a reference) before claiming its results in a paper.');
      }
      if (!method && !members[0].chosen?.validated && methodKey) {
        gap('validated', 'report', `${label}: ${methodKey} is not a graph method with a recorded validation.`, 'Use a validated method or validate this one.');
      }

      const plotted = steps.some((s) => /^(figure|map)\./.test(String(s.capability)) && (s.dependsOn || []).some((d) => groupOf(d) === group) && tasks[s.id]?.status === 'complete')
        // or its figure files: in the step's own folder, or in the folders of the planner's figure step (fig_<step>)
        || figures.some((f) => f.includes(`/${group}/`) || f.includes(`/${group}__`) || f.includes(`/fig_${group}`));
      if (!plotted) gap('figures', 'report', `${label} has no figure.`, `Add a figure step for it (e.g. find_tools "${cap?.label || capId} figure") or plot it with run_method.`);
    }

    // a replication compares with the published results
    if (REPLICATION.test(qText)) {
      const compared = steps.some((s) => /^eval\./.test(String(s.capability)) && tasks[s.id]?.status === 'complete')
        || adHoc.some((a) => /compar|benchmark|published|reference/i.test(a.name))
        || (scope?.datasets || []).some((d) => d.role === 'reference' && d.registered);
      if (!compared) gap('compared', 'report', 'The study replicates published work but its results are not compared with the published ones.', 'Register the published values (register_dataset, role reference) and add a comparison step.');
    }

    const level = gaps.some((g) => g.blocks === 'partial') ? 'partial' : gaps.length ? 'report' : 'manuscript';
    out.push({ id: q?.id || null, level, gaps });
  }

  const level = out.length ? LEVELS[Math.min(...out.map((x) => LEVELS.indexOf(x.level)))] : 'partial';
  const n = out.reduce((k, x) => k + x.gaps.length, 0);
  const summary = level === 'manuscript' ? 'Ready for a manuscript: every question is answered from the plan, with its reporting, assumptions, validation and figures.'
    : level === 'report' ? `The results stand, but ${n} gap(s) keep this a technical report rather than a manuscript.`
      : `Partial results: ${n} gap(s), at least one question is not yet answered from its plan.`;
  return { level, summary, questions: out, at: new Date().toISOString() };
}
