/**
 * server/utils/planner.js
 * ───────────────────────
 * Turns a recipe (compute/recipes/<id>.json: a DAG of capability steps) into
 * a concrete, reviewable plan for one project:
 *   - scope values ({scope.site}, {scope.period.start}, ...) are filled from
 *     the project's workflow_brief.json; anything missing is listed so the
 *     agent/UI can ask the user for exactly that;
 *   - each step gets the top-ranked implementation for its capability plus
 *     up to three alternatives (server/utils/capabilities.js), or the one
 *     the user picked via overrides;
 *   - data availability is probed for fetch steps whose skill supports a
 *     check_only run;
 *   - {steps.<id>.<field>} references are kept for the executor to bind.
 * The plan is written to <project>/.hydroclaw/plan.json and can be launched
 * as a pipeline with toPipelineTasks().
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import os from 'os';
import { capabilityIndex } from './capabilities.js';
import { loadSkillManifest, prepareSkill, buildSkillEnv, buildSpawnArgs } from './skillRunner.js';
import { listDatasets } from './datasets.js';
import { listSources, SOURCES_DIR } from './induction.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECIPES_DIR = path.join(__dirname, '..', '..', 'compute', 'recipes');
const ALTERNATIVES = 3;

// Recipes come in layers like skills: core (compute/recipes), the user's
// (~/.hydroclaw/recipes) and the project's (.hydroclaw/recipes, saved from
// confirmed plans). Earlier layers win on id clashes.
const USER_RECIPES_DIR = path.join(os.homedir(), '.hydroclaw', 'recipes');
function recipeDirs(projectPath) {
  const dirs = [{ dir: RECIPES_DIR, scope: 'core' }, { dir: USER_RECIPES_DIR, scope: 'user' }];
  if (projectPath) dirs.push({ dir: path.join(projectPath, '.hydroclaw', 'recipes'), scope: 'project' });
  return dirs;
}

export async function listRecipes(projectPath) {
  const out = [];
  const seen = new Set();
  for (const { dir, scope } of recipeDirs(projectPath)) {
    for (const f of (await fs.readdir(dir).catch(() => [])).filter((n) => n.endsWith('.json'))) {
      try {
        const r = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push({ id: r.id, title: r.title, question: r.question, scope: r.scope, steps: r.steps.length, workflows: r.workflows || [], layer: scope });
      } catch (err) {
        console.error(`[planner] Bad recipe ${f}:`, err.message);
      }
    }
  }
  return out;
}

export async function loadRecipe(id, projectPath) {
  if (!/^[a-z0-9-]+$/.test(id || '')) return null;
  for (const { dir } of recipeDirs(projectPath)) {
    try {
      return JSON.parse(await fs.readFile(path.join(dir, `${id}.json`), 'utf8'));
    } catch {}
  }
  return null;
}

/** Save the current plan's steps (with their fan-out, unexpanded) as a reusable recipe. */
export async function saveRecipe(projectPath, { id, title, question, layer = 'project' }) {
  if (!/^[a-z0-9-]{3,60}$/.test(id || '')) throw new Error('recipe id must be 3-60 lowercase letters, digits or hyphens');
  const plan = await readPlan(projectPath);
  if (!plan?.recipeSteps?.length) throw new Error('No plan to save; build one with plan_study first');
  if ((await loadRecipe(id)) && layer !== 'project') throw new Error(`A recipe '${id}' already exists`);
  const dir = layer === 'user' ? USER_RECIPES_DIR : path.join(projectPath, '.hydroclaw', 'recipes');
  await fs.mkdir(dir, { recursive: true });
  const recipe = {
    id, title: title || plan.title, question: question || plan.recipe?.question || null,
    savedFrom: projectPath, savedAt: new Date().toISOString(), steps: plan.recipeSteps,
  };
  await fs.writeFile(path.join(dir, `${id}.json`), JSON.stringify(recipe, null, 2));
  return { id, layer, file: path.join(dir, `${id}.json`), steps: recipe.steps.length };
}

// ── Scope ─────────────────────────────────────────────────────────────────────
/**
 * Normalized scope from workflow_brief.json. Accepts the current schema
 * (scope.studyArea / scope.period) and the older top-level `spatial` bbox.
 */
async function withRegistry(projectPath, datasets) {
  if (!datasets.some((d) => d.registered)) return datasets;
  const reg = new Map((await listDatasets(projectPath)).map((d) => [d.id, d]));
  return datasets.map((d) => {
    const r = d.registered ? reg.get(d.registered) : null;
    return r ? { ...d, path: r.path, format: r.format, pattern: r.pattern, variablesMap: r.variables, period: d.period || r.period } : d;
  });
}

export async function readScope(projectPath) {
  let brief = {};
  try {
    brief = JSON.parse(await fs.readFile(path.join(projectPath, 'workflow_brief.json'), 'utf8'));
  } catch {}
  const s = brief.scope || {};
  const area = s.studyArea || {};
  const legacy = brief.spatial;
  const bbox = area.bbox || (legacy && legacy.lat_min != null
    ? { west: legacy.lon_min, south: legacy.lat_min, east: legacy.lon_max, north: legacy.lat_max }
    : null);
  const centroid = bbox ? { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 } : {};
  return {
    confirmed: !!(brief.scopeConfirmed || s.confirmed),
    name: area.name || null,
    type: area.type || (bbox ? 'bbox' : null),
    site: area.site || null,
    lat: area.lat ?? centroid.lat ?? null,
    lon: area.lon ?? centroid.lon ?? null,
    bbox,
    areaKm2: area.areaKm2 ?? null,
    period: { start: s.period?.start || null, end: s.period?.end || null },
    variables: (s.variables || []).map((v) => (typeof v === 'string' ? { id: v } : v)),
    datasets: await withRegistry(projectPath, s.datasets || []),
    domains: s.domains || [],
    strata: s.strata || [],
  };
}

function lookup(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Fill {scope.x} references; returns { value, missing }. Step refs are left
 * alone. A trailing "?" ({scope.period.start?}) marks a reference optional:
 * when unset, the parameter is omitted so the skill's own default applies.
 */
function bindScope(value, scope) {
  const missing = new Set();
  const OMIT = Symbol('omit');
  const bind = (v) => {
    if (typeof v === 'string') {
      const whole = v.match(/^\{scope\.([A-Za-z0-9_.]+)(\?)?\}$/);
      if (whole) {
        const got = lookup(scope, whole[1]);
        if (got == null) {
          if (whole[2]) return OMIT;
          missing.add(`scope.${whole[1]}`);
          return v;
        }
        return got;
      }
      return v.replace(/\{scope\.([A-Za-z0-9_.]+)(\?)?\}/g, (m, k, opt) => {
        const got = lookup(scope, k);
        if (got == null) { if (!opt) missing.add(`scope.${k}`); return opt ? '' : m; }
        return String(got);
      });
    }
    if (Array.isArray(v)) return v.map(bind).filter((x) => x !== OMIT);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x)]).filter(([, x]) => x !== OMIT));
    }
    return v;
  };
  return { value: bind(value), missing: [...missing] };
}

// ── Data availability ────────────────────────────────────────────────────────
// A fetch skill that supports check_only reports coverage without downloading.
async function probeAvailability(skillId, params, projectPath) {
  const manifest = await loadSkillManifest(skillId, projectPath);
  if (!manifest?.supportsCheckOnly) return null;
  const prep = await prepareSkill(manifest, params);
  if (!prep.ok) return { status: 'unknown', detail: prep.error };
  const payload = { ...params, check_only: true };
  return new Promise((resolve) => {
    const proc = spawn(prep.bin, buildSpawnArgs(manifest, payload), {
      cwd: projectPath || manifest._dir, env: buildSkillEnv(payload, projectPath, manifest.runtime),
    });
    let out = '';
    proc.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { proc.kill(); resolve({ status: 'unknown', detail: 'availability check timed out' }); }, 30000);
    proc.on('close', () => {
      clearTimeout(timer);
      const last = out.trim().split(/\r?\n/).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((x) => x && (x.type === 'complete' || x.type === 'error'));
      if (!last) return resolve({ status: 'unknown', detail: 'no result from availability check' });
      if (last.type === 'error') return resolve({ status: 'unavailable', detail: last.message });
      resolve({ status: last.availability?.status || 'available', detail: last.availability?.detail || null, coverage: last.availability || null });
    });
    proc.on('error', (e) => { clearTimeout(timer); resolve({ status: 'unknown', detail: e.message }); });
  });
}

// ── Fan-out ──────────────────────────────────────────────────────────────────
// A step with `forEach: { dataset: "{scope.datasets}", domain: "{scope.domains}" }`
// expands into one concrete step per combination (id: <step>__<dataset>__<domain>).
// Inside it, {each.dataset.id} / {each.domain.bbox} bind the combination, and
// references to another fanned step resolve to the instance with the same
// keys; {steps.<id>[*].<field>} gathers that field from every instance.
const idSafe = (v) => String(v).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40);
const keyOf = (v) => (v && typeof v === 'object' ? v.id : v);

function resolveList(spec, scope) {
  if (Array.isArray(spec)) return spec.map((v) => (v && typeof v === 'object' ? v : { id: String(v) }));
  const m = String(spec).match(/^\{scope\.(datasets|domains|variables)(?:\?([A-Za-z]+)=([A-Za-z0-9_.-]+))?\}$/);
  if (!m) throw new Error(`forEach values must be a list or {scope.datasets|domains|variables[?field=value]}; got ${spec}`);
  const list = scope[m[1]] || [];
  return m[2] ? list.filter((x) => String(x[m[2]]) === m[3]) : list;
}

function expandFanOut(steps, scope) {
  const instances = {};
  const out = [];
  for (const step of steps) {
    if (!step.forEach) {
      instances[step.id] = [{ id: step.id, combo: {} }];
      out.push({ ...step, baseId: step.id, each: null });
      continue;
    }
    const keys = Object.keys(step.forEach);
    const lists = keys.map((k) => resolveList(step.forEach[k], scope));
    const empty = keys.filter((k, i) => !lists[i].length);
    if (empty.length) {
      instances[step.id] = [];
      out.push({ ...step, baseId: step.id, each: null, emptyFanOut: empty.map((k) => String(step.forEach[k]).replace(/[{}]/g, '')) });
      continue;
    }
    let combos = [{}];
    keys.forEach((k, i) => { combos = combos.flatMap((c) => lists[i].map((v) => ({ ...c, [k]: v }))); });
    instances[step.id] = combos.map((c) => ({ id: `${step.id}__${keys.map((k) => idSafe(keyOf(c[k]))).join('__')}`, combo: c }));
    for (const inst of instances[step.id]) out.push({ ...step, id: inst.id, baseId: step.id, each: inst.combo });
  }
  const match = (dep, each) => (instances[dep] || []).filter((i) => Object.entries(i.combo)
    .every(([k, v]) => !each || !(k in each) || keyOf(each[k]) === keyOf(v)));
  const rewrite = (v, each) => {
    if (typeof v === 'string') {
      const gather = v.match(/^\{steps\.([A-Za-z0-9_-]+)\[\*\]\.([A-Za-z0-9_.-]+)\}$/);
      // Gather the instances that share this step's keys (all of them when this step isn't fanned out).
      if (gather) return match(gather[1], each).map((i) => `{steps.${i.id}.${gather[2]}}`);
      const whole = v.match(/^\{each\.([A-Za-z0-9_]+)(?:\.([A-Za-z0-9_.]+))?\}$/);
      if (whole && each && whole[1] in each) return whole[2] ? lookup(each[whole[1]], whole[2]) : each[whole[1]];
      return v
        .replace(/\{each\.([A-Za-z0-9_]+)(?:\.([A-Za-z0-9_.]+))?\}/g, (m, k, f) => {
          if (!each || !(k in each)) return m;
          const x = f ? lookup(each[k], f) : keyOf(each[k]);
          return x && typeof x === 'object' ? JSON.stringify(x) : String(x ?? '');
        })
        .replace(/\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.-]+)\}/g, (m, dep, field) => {
          const hits = match(dep, each);
          return hits.length === 1 ? `{steps.${hits[0].id}.${field}}` : m;
        });
    }
    if (Array.isArray(v)) return v.map((x) => rewrite(x, each));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x, each)]));
    return v;
  };
  return out.map((s) => ({
    ...s,
    dependsOn: (s.dependsOn || []).flatMap((d) => match(d, s.each).map((i) => i.id)),
    params: rewrite(s.params || {}, s.each),
  }));
}

// ── Holes → candidate source functions ───────────────────────────────────────
// For a capability with no implementation, look through registered sources'
// indexes for functions whose name/docstring mention the capability's terms,
// so the agent can induce a skill instead of writing one.
async function sourceCandidates(capability, purpose) {
  const terms = [...new Set(`${capability} ${purpose || ''}`.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !['the', 'and', 'for', 'from', 'with', 'fetch', 'figure'].includes(t)))];
  const hits = [];
  for (const src of await listSources()) {
    let index;
    try { index = JSON.parse(await fs.readFile(path.join(SOURCES_DIR, src.id, '.hydroclaw-index.json'), 'utf8')); } catch { continue; }
    for (const m of index.modules || []) {
      for (const f of m.functions || []) {
        const hay = `${m.module} ${f.name} ${f.doc || ''}`.toLowerCase();
        const score = terms.filter((t) => hay.includes(t)).length;
        if (score >= 2 || (score === 1 && terms.length <= 2)) hits.push({ source: src.id, function: `${m.module}:${f.name}`, doc: f.doc, score });
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 5).map(({ score, ...h }) => h);
}

// ── Plan building ─────────────────────────────────────────────────────────────
const optionKey = (o) => o.methodId || o.skill;

function option(o) {
  return {
    kind: o.kind, key: optionKey(o), skill: o.skill, methodId: o.methodId || null, runtime: o.runtime,
    method: o.method, function: o.function || null, packages: o.packages || [], citation: o.citation || null,
    snippet: o.snippet || null, docs: o.docs || null, availability: o.availability,
    validated: o.validated, established: !!o.established, validation: o.validation, references: o.references,
    status: o.status || null, scope: o.scope || null, source: o.source || null,
    estimatedSeconds: o.estimatedSeconds, reasons: o.reasons,
  };
}

/**
 * Build (and save) a plan.
 * @param {object} args
 * @param {string} args.projectPath
 * @param {string} [args.recipeId]  recipe id, or pass `steps` for an ad-hoc plan
 * @param {Array}  [args.steps]     [{id, capability, params, dependsOn, purpose, claims, optional}]
 * @param {object} [args.overrides] { stepId: skillId | methodId | {method, script, packages?} }
 *   A package method (compute/methods/catalog.json) needs the agent's script
 *   to become runnable; without one the step is 'needs_script'.
 * @param {string[]} [args.skip]    optional step ids to leave out
 * @param {boolean} [args.checkData=true]
 */
export async function buildPlan({ projectPath, recipeId, steps, overrides = {}, skip = [], checkData = true, title }) {
  const recipe = recipeId ? await loadRecipe(recipeId, projectPath) : null;
  if (recipeId && !recipe) throw new Error(`Unknown recipe '${recipeId}'`);
  const recipeSteps = (recipe?.steps || steps || []).filter((s) => !skip.includes(s.id));
  if (!recipeSteps.length) throw new Error('A plan needs a recipe id or at least one step');

  const scope = await readScope(projectPath);
  const expanded = expandFanOut(recipeSteps, scope);
  const { index, infra } = await capabilityIndex({ projectPath });
  const missingScope = new Set();
  const warnings = [];
  const planSteps = [];

  for (const step of expanded) {
    const cap = index[step.capability];
    const options = cap?.options || [];
    let chosen = null;
    const ov = overrides[step.id] ?? overrides[step.baseId];
    const ovKey = typeof ov === 'string' ? ov : ov?.method;
    if (ovKey) {
      chosen = options.find((o) => optionKey(o) === ovKey) || null;
      if (!chosen) warnings.push(`${step.id}: '${ovKey}' does not implement ${step.capability}; using the top-ranked option`);
    }
    chosen ||= options.find((o) => o.availability !== 'unavailable') || null;
    const script = chosen?.kind === 'package' && typeof ov === 'object' ? ov.script : null;

    const manifest = chosen?.kind === 'skill' ? await loadSkillManifest(chosen.skill, projectPath) : null;
    const fixed = manifest?.capabilityParams?.[step.capability] || {};
    const bound = bindScope({ ...fixed, ...(step.params || {}) }, scope);
    if (step.emptyFanOut) bound.missing.push(...step.emptyFanOut);
    if (!step.optional) bound.missing.forEach((m) => missingScope.add(m));
    // A package method runs through its runtime's runner: the step params
    // become the script's inputs().
    const params = chosen?.kind === 'package'
      ? { name: step.id, method_id: chosen.methodId, packages: (typeof ov === 'object' && ov.packages) || chosen.packages,
          ...(chosen.imports ? { imports: chosen.imports } : {}), script, inputs: bound.value }
      : bound.value;

    planSteps.push({
      id: step.id,
      baseId: step.baseId,
      each: step.each ? Object.fromEntries(Object.entries(step.each).map(([k, v]) => [k, keyOf(v)])) : null,
      capability: step.capability,
      label: cap?.label || step.capability,
      purpose: step.purpose || null,
      optional: !!step.optional,
      dependsOn: step.dependsOn || [],
      params,
      missingScope: bound.missing,
      claims: step.claims || [],
      paperSection: step.paperSection || null,
      chosen: chosen ? option(chosen) : null,
      alternatives: options.filter((o) => optionKey(o) !== (chosen && optionKey(chosen))).slice(0, ALTERNATIVES).map(option),
      status: !chosen ? (options.length ? 'no_runnable_option' : 'no_tool')
        : bound.missing.length ? 'needs_scope'
        : chosen.kind === 'package' && !script ? 'needs_script'
        : 'ready',
    });
  }

  // Optional steps that can't run are dropped (with a note) so the rest can proceed;
  // anything depending on a dropped step goes too.
  const dropped = new Set(planSteps.filter((s) => s.optional && s.status !== 'ready').map((s) => s.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of planSteps) {
      if (!dropped.has(s.id) && s.dependsOn.some((d) => dropped.has(d))) { dropped.add(s.id); grew = true; }
    }
  }
  for (const id of dropped) {
    const s = planSteps.find((x) => x.id === id);
    s.skipReason = s.status === 'no_tool' ? `no tool or catalog package implements ${s.capability} yet`
      : s.status === 'needs_script' ? `uses ${s.chosen.methodId}; supply its script to include it`
      : s.status === 'needs_scope' ? `needs ${s.missingScope.join(', ')}`
      : s.status === 'no_runnable_option' ? 'its runtime is not installed'
      : 'depends on a step that was left out';
    warnings.push(`Optional step '${id}' left out: ${s.skipReason}`);
    s.status = 'skipped';
  }

  const active = planSteps.filter((s) => s.status !== 'skipped');
  if (checkData && missingScope.size === 0) {
    for (const s of active.filter((x) => x.capability.startsWith('fetch.') && x.chosen?.kind === 'skill')) {
      s.dataAvailability = await probeAvailability(s.chosen.skill, s.params, projectPath);
      if (s.dataAvailability?.status === 'unavailable') s.status = 'data_unavailable';
    }
  }

  const holes = [];
  for (const s of planSteps.filter((x) => x.status === 'no_tool' && !x.optional)) {
    if (holes.some((h) => h.capability === s.capability)) continue;
    holes.push({ capability: s.capability, step: s.baseId, purpose: s.purpose, candidates: await sourceCandidates(s.capability, s.purpose) });
  }
  const blocked = active.filter((s) => !['ready'].includes(s.status));
  const status = missingScope.size ? 'needs_scope' : blocked.length ? 'blocked' : 'ready';
  const plan = {
    version: 1,
    recipe: recipe ? { id: recipe.id, title: recipe.title, question: recipe.question } : null,
    title: title || recipe?.title || 'Custom analysis',
    createdAt: new Date().toISOString(),
    status,
    scope,
    missingScope: [...missingScope],
    environment: {
      python: infra.runtimes.python.version, r: infra.runtimes.r.version, node: infra.runtimes.node.version,
      quarto: infra.tools.quarto.available ? infra.tools.quarto.version : null,
    },
    steps: planSteps,
    recipeSteps,
    holes,
    estimatedSeconds: active.reduce((t, s) => t + (s.chosen?.estimatedSeconds || 10), 0),
    warnings,
  };
  if (projectPath) {
    const dir = path.join(projectPath, '.hydroclaw');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  }
  return plan;
}

export async function readPlan(projectPath) {
  try {
    return JSON.parse(await fs.readFile(path.join(projectPath, '.hydroclaw', 'plan.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Pipeline tasks for hydro-swarm from a ready plan. */
export function toPipelineTasks(plan) {
  return plan.steps
    .filter((s) => s.status === 'ready')
    .map((s) => ({
      id: s.id, skill: s.chosen.skill, params: s.params, dependsOn: s.dependsOn,
      claimChecks: s.claims, capability: s.capability, purpose: s.purpose,
    }));
}

/** Compact text table of a plan, for agents to show the user as-is. */
export function planSummary(plan) {
  const lines = [`Plan: ${plan.title} — status: ${plan.status}`];
  const scripted = plan.steps.filter((s) => s.status === 'needs_script');
  if (scripted.length) {
    lines.push(`Steps using an established package need a short script (see the method's snippet): ${scripted.map((s) => `${s.id} → ${s.chosen.methodId}`).join(', ')}. Pass it via plan_study overrides {step: {method, script}}.`);
  }
  if (plan.missingScope.length) lines.push(`Needs from the user: ${plan.missingScope.join(', ')}`);
  if (plan.holes?.length) {
    lines.push('', 'Missing capabilities (induce a skill from a source, or use run_method):');
    for (const h of plan.holes) {
      lines.push(`- ${h.capability} (step ${h.step})${h.candidates.length ? `: candidates ${h.candidates.map((c) => `${c.source} ${c.function}`).join('; ')}` : ': no candidate in registered sources'}`);
    }
  }
  lines.push('', '| # | Step | Tool (runtime) | Method | Why | Alternatives |', '|---|---|---|---|---|---|');
  const groups = [];
  for (const s of plan.steps) {
    const g = groups.find((x) => x.baseId === (s.baseId || s.id));
    if (g) g.items.push(s); else groups.push({ baseId: s.baseId || s.id, items: [s] });
  }
  groups.map((g) => {
    const s = g.items[0];
    if (g.items.length === 1) return s;
    const counts = {};
    g.items.forEach((x) => { counts[x.status] = (counts[x.status] || 0) + 1; });
    const keys = Object.keys(s.each || {});
    return { ...s, purpose: `${s.purpose || s.label} ×${g.items.length} (${keys.join(' × ')})`, status: Object.keys(counts).length === 1 ? s.status : Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ') };
  }).forEach((s, i) => {
    const c = s.chosen;
    const tool = c ? (c.kind === 'package' ? `${c.methodId} (${c.runtime} package)` : `${c.skill} (${c.runtime})`) : '—';
    const why = c ? c.reasons.join('; ') : s.skipReason || (s.status === 'no_tool' ? 'no tool implements this yet' : 'no runnable option');
    const alts = s.alternatives.map((a) => `${a.key} (${a.runtime}${a.kind === 'package' ? ' package' : ''}, ${a.availability})`).join('; ') || '—';
    const flag = s.status === 'ready' ? '' : ` **[${s.status}]**`;
    lines.push(`| ${i + 1} | ${s.purpose || s.label}${flag} | ${tool} | ${c?.method || '—'} | ${why} | ${alts} |`);
  });
  const data = plan.steps.filter((s) => s.dataAvailability);
  if (data.length) {
    lines.push('', 'Data availability:');
    data.forEach((s) => lines.push(`- ${s.label}: ${s.dataAvailability.status}${s.dataAvailability.detail ? ` — ${s.dataAvailability.detail}` : ''}`));
  }
  if (plan.warnings.length) lines.push('', ...plan.warnings.map((w) => `Note: ${w}`));
  lines.push('', `Estimated run time: ~${Math.max(1, Math.round(plan.estimatedSeconds / 60))} min. Environment: ${[plan.environment.python, plan.environment.r, plan.environment.node].filter(Boolean).join(', ')}.`);
  return lines.join('\n');
}
