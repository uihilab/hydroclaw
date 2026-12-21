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
 * Each plan answers one of the study's questions (server/utils/questions.js)
 * and is written to <project>/.hydroclaw/questions/<id>/plan.json; it can be
 * launched as a pipeline with toPipelineTasks(). A step may use another
 * question's results with {questions.<id>.steps.<step>.<field>}, bound when the
 * plan is built.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import os from 'os';
import { capabilityIndex } from './capabilities.js';
import { loadGraph, planGoal, inputVariables, parseType, formatType } from './graph.js';
import { getInfra } from './infra.js';
import { loadSkillManifest, prepareSkill, buildSkillEnv, buildSpawnArgs } from './skillRunner.js';
import { listDatasets } from './datasets.js';
import { coverageFor, uncovered } from './coverage.js';
import { listSources, SOURCES_DIR } from './induction.js';
import { resolveQuestion, narrowScope, bindQuestionRefs, planFileOf, readQuestions, placeQuestions, addQuestion, DEFAULT_QUESTION } from './questions.js';
import { stepFolder, takesOutputDir, writeQuestionFolder, studyUnits } from './layout.js';
import { checkScript, describeViolations } from './scriptGuard.js';
import { libraryScript } from './methodLibrary.js';
import { cacheKey, cachedDownload } from './sharedDownloads.js';
import { planTokenEstimate } from './usage.js';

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

/** The recipe that serves a dashboard workflow (recipe.workflows), if any. */
export async function recipeForWorkflow(workflowId, projectPath) {
  if (!workflowId) return null;
  return (await listRecipes(projectPath)).find((r) => (r.workflows || []).includes(workflowId))?.id || null;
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
export async function saveRecipe(projectPath, { id, title, question, questionId, layer = 'project' }) {
  if (!/^[a-z0-9-]{3,60}$/.test(id || '')) throw new Error('recipe id must be 3-60 lowercase letters, digits or hyphens');
  const plan = await readPlan(projectPath, questionId);
  if (!plan?.recipeSteps?.length) throw new Error('No plan to save; build one with plan_study first');
  if ((await loadRecipe(id)) && layer !== 'project') throw new Error(`A recipe '${id}' already exists`);
  const dir = layer === 'user' ? USER_RECIPES_DIR : path.join(projectPath, '.hydroclaw', 'recipes');
  await fs.mkdir(dir, { recursive: true });
  const recipe = {
    id, title: title || plan.title, question: question || plan.recipe?.question || plan.question?.text || null,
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
    // Keys datasets are fetched by: gauges (the study gauge unless several are
    // set), weather stations, and the hydrologic unit and state (from the gauge
    // lookup, a study area or a huc domain).
    sites: area.sites?.length ? area.sites : area.site ? [area.site] : null,
    stations: area.stations?.length ? area.stations : null,
    huc: area.huc || (s.domains || []).find((d) => d.huc)?.huc || null,
    state: area.state || null,
    variables: (s.variables || []).map((v) => (typeof v === 'string' ? { id: v } : v)),
    // si or us: the user's choice, else by where the study is.
    units: studyUnits(s),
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

// Sources a plan may route around when probes find them empty, before it stops and says so.
const MAX_REROUTES = 4;

// ── Data availability ────────────────────────────────────────────────────────
// A fetch skill that supports check_only reports coverage without downloading.
async function probeAvailability(skillId, params, projectPath) {
  const manifest = await loadSkillManifest(skillId, projectPath);
  if (!manifest?.supportsCheckOnly) return null;
  // Already downloaded (this study's step cache or the downloads shared by all studies): available, and the
  // service is not asked again (thirty probes per re-plan are what trip a rate limit).
  const key = await cacheKey(manifest, params || {}, projectPath).catch(() => null);
  if (key && (await cachedDownload(projectPath, key))) return { status: 'available', detail: 'already downloaded' };
  const prep = await prepareSkill(manifest, params);
  if (!prep.ok) return { status: 'unknown', detail: prep.error };
  const payload = { ...params, check_only: true };
  return new Promise((resolve) => {
    const proc = spawn(prep.bin, buildSpawnArgs(manifest, payload), {
      cwd: projectPath || manifest._dir, env: buildSkillEnv(payload, projectPath, manifest.runtime, manifest.id),
    });
    let out = '';
    proc.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { proc.kill(); resolve({ status: 'unknown', detail: 'availability check timed out' }); }, 30000);
    proc.on('close', () => {
      clearTimeout(timer);
      const last = out.trim().split(/\r?\n/).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((x) => x && (x.type === 'complete' || x.type === 'error'));
      if (!last) return resolve({ status: 'unknown', detail: 'no result from availability check' });
      // A refusal (rate limit, outage, timeout) says nothing about the data: unknown, so the plan is not blocked.
      if (last.type === 'error' && /\b(429|5\d\d)\b|rate.?limit|too many requests|unreachable|timed? ?out|temporar/i.test(String(last.message))) {
        return resolve({ status: 'unknown', detail: String(last.message).slice(0, 300) });
      }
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

// ── Goal planning over the method graph ──────────────────────────────────────
// Cost of a capability from the implementation a run would use: the best-ranked
// one whose runtime is available (as in resolveStep). A validated skill whose
// runtime is missing outranks a ready package function in the ranking, but it
// cannot run, so it does not set the price.
function capabilityCost(entry) {
  const options = entry?.options || [];
  if (!options.length) return 20;
  const o = options.find((x) => x.availability !== 'unavailable');
  if (!o) return 10;
  if (o.kind === 'skill') return o.status === 'induced' && !o.validated ? 6 : o.validated ? 1 : 2;
  // A container: 5 when its image is here, 7 plus up to 3 for its download size when it must be pulled.
  if (o.runtime === 'container') return o.availability === 'ready' ? 5 : 7 + Math.min(3, o.sizeGB ?? 3);
  return o.availability === 'ready' ? 3 : 4;
}

// Other scales of the same place, in the order a method is tried at them.
const SCALE_FALLBACK = { point: ['basin', 'profile', 'stations'], basin: ['region', 'grid'], region: ['grid', 'stations'] };
const SCALE_LABEL = { basin: "the drainage basin of the study point", profile: 'ocean profiles near the study point', stations: "the study's sites", region: 'the study region', grid: 'the grid of the study region' };
const SPACE_BY_AREA = { gage: 'point', point: 'point', station: 'point', basin: 'basin', bbox: 'region', region: 'region', stations: 'stations', grid: 'grid' };

/**
 * Compose steps for a goal ({capability} or {type}, optional variables, space,
 * params), or for several goals as one graph, by hyperpath search over the
 * method graph (server/utils/graph.js). prefer/avoid steer the search to or
 * away from datasets and capabilities; explore adds a look at each fetched
 * series and a figure of each result.
 */
export async function stepsForGoal(projectPath, goal, question = null, { goals, prefer = [], avoid = [], explore = true } = {}) {
  const scope = narrowScope(await readScope(projectPath), question);
  const graph = loadGraph({ projectPath });
  const { index } = await capabilityIndex({ projectPath });
  const infra = await getInfra();
  const registered = (await listDatasets(projectPath)).filter((d) => d.produces).map((d) => ({ id: d.id, path: d.path, produces: d.produces }));
  const variables = goal?.variables?.length ? goal.variables : scope.variables.map((v) => v.id);
  const space = goal?.space || SPACE_BY_AREA[scope.type] || undefined;
  const plan = (s, away) => planGoal({
    graph,
    capability: goal?.capability,
    type: goal?.type,
    variables,
    space: s,
    params: goal?.params || {},
    goals,
    prefer,
    avoid: away,
    explore: explore !== false,
    costOf: (id) => capabilityCost(index[id]),
    registered,
    infra: { credentials: { earthdata: !!infra.credentials?.nasa_earthdata, cds: !!infra.credentials?.copernicus_cds } },
    diagnostics: goal?.diagnostics !== false,
  });
  const compose = (away) => {
    let r = plan(space, away);
    // A method may work at another scale of the same place: a basin method at a gauge works on
    // its drainage basin, an ocean-profile method at a point on the profiles near it, a region's
    // data may exist only on a grid. Try those in turn, and say which was used.
    if (space && !goal?.space && !goals?.some((g) => g.space)) {
      for (const alt of SCALE_FALLBACK[space] || []) {
        if (r.steps.length && !r.unresolved.length) break;
        const other = plan(alt, away);
        if (other.steps.length && other.unresolved.length < (r.steps.length ? r.unresolved.length : Infinity)) {
          const what = (r.steps.length ? r.unresolved : []).join(', ') || 'the goal';
          r = { ...other, space: alt, note: `No path at ${space} scale for ${what}; planned on ${SCALE_LABEL[alt]} instead (set goal.space to choose).` };
        }
      }
    }
    return r;
  };
  // Data that cannot serve the study (outside its area, no record in its period) is left out unless preferred.
  const gaps = new Map(uncovered(Object.values(graph.datasets), scope, graph.aliases).filter((g) => !prefer.includes(g.id)).map((g) => [g.id, g.note]));
  // A fetch capability planned on its own reads its datasets: left out when all of them are.
  for (const c of Object.values(graph.capabilities)) {
    const served = Object.values(graph.datasets).filter((d) => d.fetch === c.id);
    if (served.length && !prefer.includes(c.id) && served.every((d) => gaps.has(d.id))) gaps.set(c.id, gaps.get(served[0].id));
  }
  const dataOf = (r) => [...new Set(r.steps.map((s) => s.dataset || (s.capability?.startsWith('fetch.') ? s.capability : null)).filter(Boolean))];
  const worse = (a, b) => !a.steps.length ? b.steps.length > 0 : a.unresolved.length > b.unresolved.length;
  let result = compose([...avoid, ...gaps.keys()]);
  const dataNotes = [];
  let leftOut = [];
  if (gaps.size) {
    const all = compose(avoid);
    if (worse(result, all)) {
      // Only data that may not cover the study reaches the goal: plan with it, and say so.
      result = all;
      const risky = dataOf(all).filter((id) => gaps.has(id));
      dataNotes.push(`No dataset that covers the study's area and period reaches ${risky.length ? 'every goal' : 'the goal'}; the plan uses ${risky.map((id) => `${id} (${gaps.get(id)})`).join('; ')}. Check it with find_data, or add data you have (register_dataset).`);
    } else {
      leftOut = dataOf(all).filter((id) => gaps.has(id)).map((id) => ({ id, note: gaps.get(id) }));
      if (leftOut.length) dataNotes.push(`Left out data that cannot serve this study: ${leftOut.map((d) => `${d.id}, ${d.note}`).join('; ')}.`);
    }
  }
  for (const id of dataOf(result)) {
    const c = coverageFor(graph.datasets[id] || {}, scope, graph.aliases);
    if (c.period === 'partial') dataNotes.push(`${id}: ${c.note}.`);
  }
  result = { ...result, dataNotes, leftOut };
  if (!result.steps.length) {
    // Say, for each goal, what it lacks.
    throw new Error((goals?.length ? goals : [goal]).map((g) => {
      const id = g.capability || g.type;
      const need = g.capability ? inputVariables(graph, g.capability) : [];
      const have = g.variables?.length ? g.variables : variables;
      if (need.length && !have.length) return `${id} works on any variable: give goal.variables (e.g. ['discharge']) or set scope variables`;
      if (need.length > have.length) return `${id} takes ${need.length} variables, one per input (${Object.keys(graph.capabilities[id].in || {}).join(', ')}): give goal.variables with ${need.length} ids, e.g. ['discharge', 'precipitation']`;
      return `No path in the method graph reaches ${id}: try other sources (prefer, avoid), add the data (register_dataset), or propose the missing capability (hydro propose_capability)`;
    }).join('; '));
  }
  return result;
}

// ── Data discovery ───────────────────────────────────────────────────────────
// Logins this machine can be checked for (get_environment); others are the provider's.
const CREDENTIAL = { earthdata: 'nasa_earthdata', cds: 'copernicus_cds' };
const AREA_RANK = { true: 0, null: 1, false: 2 };
const PERIOD_RANK = { full: 0, null: 1, partial: 2, none: 3 };

/** Variable ids a name stands for: the id, an alias, or ids and labels that contain it. */
function variableIds(graph, name) {
  const n = String(name).toLowerCase().trim();
  const vars = Object.values(graph.variables);
  const exact = vars.filter((v) => v.id.toLowerCase() === n || (v.aliases || []).some((a) => a.toLowerCase() === n));
  if (exact.length) return exact.map((v) => v.id);
  return vars.filter((v) => v.id.toLowerCase().includes(n) || String(v.label || '').toLowerCase().includes(n)).map((v) => v.id);
}

/**
 * Which data can serve the study: for each variable (default the scope's),
 * the catalog and registered datasets that hold it, whether each covers the
 * study's area and period, the credentials it needs, and whether a fetch
 * skill implements it; best first. query instead searches labels and providers.
 */
export async function findData(projectPath, { variables, query, question, includeUncovered = false, limit = 8 } = {}) {
  const scope = projectPath ? narrowScope(await readScope(projectPath), question) : { variables: [], period: {} };
  const graph = loadGraph({ projectPath });
  const { index, infra } = await capabilityIndex({ projectPath });
  const registered = projectPath ? (await listDatasets(projectPath)).filter((d) => d.produces) : [];
  const names = variables?.length ? variables : query ? [] : scope.variables.map((v) => v.id);
  if (!names.length && !query) throw new Error('Give variables (e.g. ["discharge", "precipitation"]) or a query, or set the study variables with set_scope');
  const A = graph.aliases;
  const typesOf = (d) => Object.values(d.produces || {}).map((s) => parseType(s, A)).filter(Boolean);
  const row = (d, vars) => {
    const c = coverageFor(d, scope, A);
    const auth = d.access?.auth || 'none';
    const key = CREDENTIAL[auth];
    const modelled = typesOf(d).some((t) => t.role === 'simulated' || t.role === 'prediction' || t.role === 'tide');
    return {
      id: d.id, label: d.label, provider: d.provider,
      types: typesOf(d).filter((t) => !vars || t.vars.some((v) => vars.includes(v))).map(formatType),
      coverage: d.coverage || null, coversArea: c.area, coversPeriod: c.period, ...(c.note ? { note: c.note } : {}),
      auth, credentials: auth === 'none' ? 'not needed' : key ? (infra.credentials?.[key] ? 'set' : 'missing') : 'see the provider',
      fetch: d.fetch, fetchable: !!index[d.fetch]?.options?.length, ...(modelled ? { modelOutput: true } : {}),
    };
  };
  // Observations before model output; then coverage, credentials, and a fetch skill to get it.
  const rank = (r) => (r.modelOutput ? 100 : 0) + AREA_RANK[r.coversArea] * 10 + PERIOD_RANK[r.coversPeriod] * 3 + (r.credentials === 'missing' ? 2 : 0) + (r.fetchable ? 0 : 1);
  const pick = (rows) => {
    const usable = rows.filter((r) => includeUncovered || (r.coversArea !== false && r.coversPeriod !== 'none'));
    return { datasets: usable.sort((a, b) => rank(a) - rank(b)).slice(0, limit), leftOut: rows.length - usable.length };
  };
  const ownRows = (vars) => registered.filter((d) => typesOf(d).some((t) => !vars || t.vars.some((v) => vars.includes(v))))
    .map((d) => ({ id: d.id, label: d.label || d.id, registered: true, path: d.path, types: typesOf(d).map(formatType), coversArea: true, coversPeriod: null }));

  const results = names.map((name) => {
    const ids = variableIds(graph, name);
    if (!ids.length) return { variable: name, error: `No variable '${name}' in the method graph; try another name, or a query` };
    const catalog = Object.values(graph.datasets).filter((d) => typesOf(d).some((t) => t.vars.some((v) => ids.includes(v)))).map((d) => row(d, ids));
    const { datasets, leftOut } = pick(catalog);
    return { variable: name, matches: ids, registered: ownRows(ids), datasets, ...(leftOut ? { leftOut } : {}) };
  });
  if (query) {
    const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (d) => { const text = `${d.id} ${d.label} ${d.provider} ${d.coverage?.space || ''}`.toLowerCase(); return words.every((w) => text.includes(w)); };
    const { datasets, leftOut } = pick(Object.values(graph.datasets).filter(hit).map((d) => row(d, null)));
    results.push({ query, datasets, ...(leftOut ? { leftOut } : {}) });
  }
  const stations = results.some((r) => r.datasets?.some((d) => d.types.some((t) => /<[^,]+,(point|stations)>/.test(t))));
  return {
    place: scope.type ? { type: scope.type, lat: scope.lat, lon: scope.lon, bbox: scope.bbox || null } : null,
    period: scope.period?.start || scope.period?.end ? scope.period : null,
    results,
    next: [
      ...(stations ? ['Station data: find_sites lists the gauges, wells or stations near the study with their record lengths.'] : []),
      'Use a dataset in a plan with plan_study prefer: [id]; data outside the study area or period is left out of plans automatically.',
      'Data you already have: register_dataset. Community datasets and models: find_apps.',
      ...(results.some((r) => r.datasets && !r.datasets.length && !r.registered?.length) ? ['Nothing in the catalog covers a variable here: propose a dataset with propose_capability (datasets), or register your own.'] : []),
    ],
  };
}

// ── Edits to a composed plan ─────────────────────────────────────────────────
// The model can change the graph a goal or recipe composed: add steps (any
// capability, also one the method graph lacks, which then shows as a hole),
// remove steps, or replace a step's capability, method, params or inputs.
// Edges follow the {steps.<id>.<field>} references in params, plus dependsOn.
const stepRefs = (v) => [...JSON.stringify(v ?? null).matchAll(/\{steps\.([A-Za-z0-9_-]+)(?:\[\*\])?\./g)].map((m) => m[1]);

export function applyEdits(steps, edits, notes = []) {
  if (!edits) return steps;
  let out = steps.map((s) => ({ ...s }));
  for (const [id, patch] of Object.entries(edits.replace || {})) {
    const s = out.find((x) => x.id === id);
    if (!s) { notes.push(`edits.replace: there is no step '${id}' (steps: ${out.map((x) => x.id).join(', ')})`); continue; }
    // params merge into the step's own; a null removes one.
    const params = { ...(s.params || {}), ...(patch.params || {}) };
    for (const [k, v] of Object.entries(patch.params || {})) if (v === null) delete params[k];
    if (patch.capability && patch.capability !== s.capability) delete s.routes;
    Object.assign(s, patch, { params, dependsOn: [...new Set([...(patch.dependsOn || s.dependsOn || []), ...stepRefs(patch.params)])], edited: true });
  }
  const known = new Set(out.map((s) => s.id));
  const gone = new Set();
  for (const id of edits.remove || []) {
    if (known.has(id)) gone.add(id);
    else notes.push(`edits.remove: there is no step '${id}'`);
  }
  // A step that reads a removed step goes too, unless an added step takes that id over.
  const taken = new Set((edits.add || []).map((s) => s?.id));
  for (let grew = gone.size > 0; grew;) {
    grew = false;
    for (const s of out) {
      if (gone.has(s.id)) continue;
      const reads = [...new Set([...(s.dependsOn || []), ...stepRefs(s.params)])].filter((d) => gone.has(d) && !taken.has(d));
      if (reads.length) {
        gone.add(s.id);
        grew = true;
        notes.push(`edits.remove: '${s.id}' was removed too, as it reads ${reads.join(', ')}`);
      }
    }
  }
  out = out.filter((s) => !gone.has(s.id));
  for (const st of edits.add || []) {
    if (!st?.id || !st?.capability) { notes.push('edits.add: each step needs an id and a capability'); continue; }
    if (out.some((s) => s.id === st.id)) { notes.push(`edits.add: '${st.id}' exists; change it with edits.replace`); continue; }
    out.push({ params: {}, ...st, dependsOn: [...new Set([...(st.dependsOn || []), ...stepRefs(st.params)])], added: true });
  }
  const ids = new Set(out.map((s) => s.id));
  for (const s of out) {
    const missing = [...new Set([...(s.dependsOn || []), ...stepRefs(s.params)])].filter((d) => !ids.has(d));
    if (missing.length) notes.push(`${s.id} reads ${missing.join(', ')}, which is not a step of this plan`);
  }
  return out;
}

/**
 * When each step can run: steps whose inputs are in run together (a wave),
 * and the longest chain of steps (the critical path) sets the run time.
 */
export function scheduleOf(steps) {
  const by = new Map(steps.map((s) => [s.id, s]));
  const secs = (s) => s.chosen?.estimatedSeconds || 10;
  const wave = new Map();
  const finish = new Map();
  const via = new Map();
  const visit = (id, seen = new Set()) => {
    if (finish.has(id) || seen.has(id)) return;
    seen.add(id);
    const deps = (by.get(id).dependsOn || []).filter((d) => by.has(d));
    deps.forEach((d) => visit(d, seen));
    const prev = deps.reduce((best, d) => (best == null || (finish.get(d) ?? 0) > (finish.get(best) ?? 0) ? d : best), null);
    wave.set(id, deps.length ? Math.max(...deps.map((d) => wave.get(d) ?? 0)) + 1 : 0);
    finish.set(id, (prev ? finish.get(prev) ?? 0 : 0) + secs(by.get(id)));
    via.set(id, prev);
  };
  steps.forEach((s) => visit(s.id));
  const waves = [];
  for (const s of steps) (waves[wave.get(s.id)] ??= []).push(s.id);
  let end = null;
  for (const s of steps) if (end == null || finish.get(s.id) > finish.get(end)) end = s.id;
  const critical = [];
  for (let id = end; id; id = via.get(id)) critical.unshift(id);
  return { waves: waves.filter(Boolean), critical, wallSeconds: end ? finish.get(end) : 0, serialSeconds: steps.reduce((t, s) => t + secs(s), 0) };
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
    // a published model image: what runs, from whom, and how large the first download is
    ...(o.runtime === 'container' ? { image: o.image || null, sizeGB: o.sizeGB ?? null, publisher: o.publisher || null } : {}),
  };
}

/**
 * Package scripts already written in a study, by capability and method: the
 * newest original from the saved plans of its questions (copies taken from
 * another question don't count, so a fix in q1 reaches q2 on its next build).
 * Scripts read their stations and settings from inputs(), so one written for
 * q1 runs unchanged for q2.
 */
async function studyScripts(projectPath) {
  const ids = (await readQuestions(projectPath)).questions.map((q) => q.id);
  const plans = [];
  for (const qid of ids) {
    try { plans.push({ qid, plan: JSON.parse(await fs.readFile(path.join(projectPath, planFileOf(qid)), 'utf8')) }); } catch { /* no plan yet */ }
  }
  plans.sort((a, b) => String(b.plan.createdAt || '').localeCompare(String(a.plan.createdAt || '')));
  const found = new Map();
  for (const { qid, plan } of plans) {
    for (const st of plan.steps || []) {
      if (!st.params?.script || !st.chosen?.methodId || st.scriptFrom || st.scriptReused) continue;
      const entry = { script: st.params.script, packages: st.params.packages, from: qid };
      for (const key of [`${st.baseId || st.id}|${st.capability}|${st.chosen.methodId}`, `${st.capability}|${st.chosen.methodId}`]) {
        if (!found.has(key)) found.set(key, entry);
      }
    }
  }
  return found;
}

/**
 * Build (and save) a plan.
 * @param {object} args
 * @param {string} args.projectPath
 * @param {string} [args.recipeId]  recipe id, or pass `steps` for an ad-hoc plan
 * @param {Array}  [args.steps]     [{id, capability, params, dependsOn, purpose, claims, optional}]
 * @param {object} [args.goal]      {capability | type, variables?, space?, params?}: composed over the method graph
 * @param {Array}  [args.goals]     several goals, composed into one graph that shares data and transforms
 * @param {string[]} [args.prefer]  dataset or capability ids the composition routes through when they can serve
 * @param {string[]} [args.avoid]   dataset or capability ids it never uses
 * @param {boolean} [args.explore=true] add a look at each fetched series and a figure of each goal's result
 * @param {object} [args.edits]     {add: [steps], remove: [ids], replace: {id: {capability?, method?, params?, dependsOn?}}} on the composed or recipe steps
 * @param {object} [args.overrides] { stepId: skillId | methodId | {method, script, packages?} }
 *   A package method (compute/methods/catalog.json) needs the agent's script
 *   to become runnable; without one the step is 'needs_script'.
 * @param {string[]} [args.skip]    optional step ids to leave out
 * @param {boolean} [args.checkData=true]
 * @param {string}  [args.question]  question id (q1, q2…); the active one when omitted
 */
export async function buildPlan({ projectPath, recipeId, steps, goal, goals, prefer, avoid, explore, edits, overrides = {}, skip = [], checkData = true, title, question, rerouted = [] }) {
  // Edits or overrides alone change the question's saved plan: its recipe (or steps), the method
  // chosen for each step and the agent's scripts carry over, and the new edits apply on top.
  if (projectPath && !recipeId && !steps?.length && !goal && !goals?.length && (edits || Object.keys(overrides || {}).length)) {
    const saved = await readPlan(projectPath, question);
    if (saved?.recipeSteps?.length) {
      const carried = {};
      for (const st of saved.steps || []) {
        const key = st.chosen?.key;
        if (!key || st.standard) continue;
        carried[st.baseId || st.id] = st.scriptSource === 'agent' && st.params?.script ? { method: key, script: st.params.script } : key;
      }
      overrides = { ...carried, ...(overrides || {}) };
      question ||= saved.question?.id;
      if (saved.recipe?.id) { recipeId = saved.recipe.id; edits = mergeEdits(saved.edits, edits); }
      else {
        // the study-level steps (map, data overview) are added again by the planner
        const standard = new Set((saved.steps || []).filter((st) => st.standard).map((st) => st.baseId || st.id));
        const seen = new Set();
        steps = saved.recipeSteps.filter((st) => !standard.has(st.id) && !seen.has(st.id) && seen.add(st.id));
      }
    }
  }
  const recipe = recipeId ? await loadRecipe(recipeId, projectPath) : null;
  if (recipeId && !recipe) throw new Error(`Unknown recipe '${recipeId}'`);
  const goalName = goals?.length ? goals.map((g) => g.capability || g.type).join(' + ') : goal ? goal.capability || goal.type : null;
  // A study without questions gets q1 from the first plan.
  const q = projectPath
    ? await resolveQuestion(projectPath, question, { create: true, text: recipe?.question || title || (goalName ? `Plan for ${goalName}` : null) })
    : null;
  const composed = !recipe && !steps?.length && (goal || goals?.length) ? await stepsForGoal(projectPath, goal, q, { goals, prefer, avoid, explore }) : null;
  const editNotes = [];
  const places = projectPath ? await placeQuestions(projectPath) : [];
  // With several questions about places, a recipe's comparison steps get a question of their own.
  if (projectPath && recipe?.synthesis && places.length > 1 && !(await readQuestions(projectPath)).questions.some((x) => x.kind === 'synthesis')) {
    await addQuestion(projectPath, { text: recipe.synthesis.question, kind: 'synthesis', active: false });
  }
  const synthesis = q?.kind === 'synthesis';
  const own = applyEdits(synthesis ? recipe?.synthesis?.steps || steps || [] : recipe?.steps || steps || composed?.steps || [], edits, editNotes);
  // The study-level steps (map, data overview) go to the synthesis question, or to the only question.
  const studyLevel = projectPath && (synthesis || (places.length <= 1 && !(await readQuestions(projectPath)).questions.some((x) => x.kind === 'synthesis')));
  // Whoever wrote the steps (goal composition, a recipe, the agent), each result gets its figure and its assumption checks.
  const graphForPlan = loadGraph({ projectPath });
  const recipeSteps = [...own, ...resultFigures(own, graphForPlan), ...assumptionChecks(own, graphForPlan),
    ...(studyLevel ? standardSteps(own, synthesis, recipe?.steps || []) : [])].filter((s) => !skip.includes(s.id));
  if (!recipeSteps.length) throw new Error('A plan needs a recipe id or at least one step');

  const scope = narrowScope(await readScope(projectPath), q);
  const expanded = expandFanOut(recipeSteps, scope);
  const { index, infra } = await capabilityIndex({ projectPath });
  const missingScope = new Set();
  const warnings = [...editNotes];
  if (composed?.note) warnings.push(composed.note);
  if (composed?.dataNotes) warnings.push(...composed.dataNotes);
  for (const r of rerouted) warnings.push(`${r.id} has no data for this study${r.detail ? ` (${r.detail})` : ''}; planned with other sources.`);
  if (rerouted.length > 1) warnings.push('Several sources had no data here: check the study site itself (find_sites lists the gauges and stations near it, with their records).');
  if (composed?.unresolved?.length) warnings.push(`No path in the method graph reaches ${composed.unresolved.join(', ')}; the other goals are planned.`);
  const planSteps = [];
  const written = projectPath && q ? await studyScripts(projectPath) : new Map();
  // With a recipe, steps passed alongside it still carry their scripts and
  // methods: take those as overrides rather than dropping them.
  if (recipe && steps?.length) {
    overrides = { ...overrides };
    for (const st of steps) {
      const p = st?.params || {};
      const script = p.script || st?.script;
      if (st?.id && script && overrides[st.id] == null) {
        overrides[st.id] = { method: p.method_id || st.method, script, ...(p.packages ? { packages: p.packages } : {}) };
      }
    }
    warnings.push('The recipe defines the steps; scripts passed in steps were applied as overrides.');
  }

  for (const step of expanded) {
    const cap = index[step.capability];
    const options = cap?.options || [];
    let chosen = null;
    // A recipe step may name the method it needs (step.method); an override still wins.
    const ov = overrides[step.id] ?? overrides[step.baseId] ?? step.method;
    const ovKey = typeof ov === 'string' ? ov : ov?.method;
    if (ovKey) {
      chosen = options.find((o) => optionKey(o) === ovKey) || null;
      if (!chosen) warnings.push(`${step.id}: '${ovKey}' does not implement ${step.capability}; using the top-ranked option`);
    }
    // A skill ranked first stays first; otherwise an implementation HydroClaw has its own script for
    // beats one the agent would have to write.
    if (!chosen) {
      const top = options.find((o) => o.availability !== 'unavailable');
      if (top?.kind === 'package') {
        for (const o of options) {
          if (o.availability === 'unavailable' || o.kind !== 'package') continue;
          if ((await libraryScript(o.methodId, step.capability, step.params || {}))?.script) { chosen = o; break; }
        }
      }
    }
    chosen ||= options.find((o) => o.availability !== 'unavailable') || null;
    // HydroClaw's own script for the method comes first; the agent cannot replace it.
    const lib = chosen?.kind === 'package' ? await libraryScript(chosen.methodId, step.capability, step.params || {}) : null;
    let given = chosen?.kind === 'package' && typeof ov === 'object' ? ov.script : null;
    if (given && lib?.script) {
      warnings.push(`${step.id}: ${chosen.methodId} runs HydroClaw's library script (${lib.file}); the script passed for it was not used`);
      given = null;
    }
    // An agent's script is checked now, so a refused one never enters the plan.
    if (given) {
      const chk = checkScript(given, { runtime: chosen.runtime === 'container' ? 'python' : chosen.runtime, capability: step.capability, methodId: chosen.methodId, inputs: step.params });
      if (!chk.ok) {
        warnings.push(`${step.id}: the script passed for it was refused and not used:\n${describeViolations(chk.violations)}`);
        given = null;
      }
    }
    if (lib?.missing) warnings.push(`${step.id}: HydroClaw's script for ${chosen.methodId} needs ${lib.missing.join(', ')}, which this step does not give it`);
    // Without a script of its own, a package step takes the one this study already has.
    // By step first; by capability and method only when no other step of this plan shares the capability
    // (two steps with one method can still do different jobs, e.g. chi at three thresholds and chi(u)).
    const alone = expanded.filter((x) => (x.baseId || x.id) !== (step.baseId || step.id) && x.capability === step.capability).length === 0;
    const byStep = chosen?.kind === 'package' && !given ? written.get(`${step.baseId || step.id}|${step.capability}|${chosen.methodId}`) || null : null;
    const byMethod = chosen?.kind === 'package' && !given && !byStep && alone ? written.get(`${step.capability}|${chosen.methodId}`) || null : null;
    const reused = byStep || byMethod;
    // A script this study already has is checked too: one that breaks the rules is not reused.
    let kept = reused;
    if (kept?.script && !lib?.script && !given) {
      const chk = checkScript(kept.script, { runtime: chosen.runtime === 'container' ? 'python' : chosen.runtime, capability: step.capability, methodId: chosen.methodId, inputs: step.params });
      if (!chk.ok) {
        warnings.push(`${step.id}: the script this study already had for it was refused and must be rewritten:
${describeViolations(chk.violations)}`);
        kept = null;
      }
    }
    const script = lib?.script || given || kept?.script || null;

    const runner = chosen?.skill ? await loadSkillManifest(chosen.skill, projectPath) : null;
    const manifest = chosen?.kind === 'skill' ? runner : null;
    const fixed = manifest?.capabilityParams?.[step.capability] || {};
    const bound = bindScope({ ...fixed, ...(step.params || {}) }, scope);
    if (step.emptyFanOut) bound.missing.push(...step.emptyFanOut);
    if (!step.optional) bound.missing.forEach((m) => missingScope.add(m));
    // A package method runs through its runtime's runner: the step params
    // become the script's inputs().
    const unlinked = chosen?.kind === 'package'
      ? { name: step.id, method_id: chosen.methodId, packages: (lib?.script && lib.packages) || (typeof ov === 'object' && ov.packages) || reused?.packages || chosen.packages,
          ...(chosen.imports ? { imports: chosen.imports } : {}), script, inputs: bound.value }
      : bound.value;
    const linked = projectPath ? await bindQuestionRefs(unlinked, projectPath, q?.id) : { value: unlinked, waiting: [], uses: [] };
    const params = linked.value;
    // A fetch writes to its dataset's folder (shared by questions asking for
    // the same data), any other step to its question's folder (see layout.js).
    let dataset = null;
    if (q && params && typeof params === 'object' && params.output_dir == null && takesOutputDir(chosen, runner)) {
      const where = stepFolder({ capability: step.capability, chosen, params, qid: q.id, stepId: step.id });
      params.output_dir = where.dir;
      dataset = where.dataset;
    }
    // Figures and tables show the study's units (units.py); a change re-makes them.
    if (params && typeof params === 'object' && !step.capability.startsWith('fetch.')) params.display_units = scope.units;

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
      dataset,
      usesQuestions: linked.uses,
      standard: !!step.standard,
      missingScope: bound.missing,
      waitingOn: linked.waiting,
      claims: step.claims || [],
      paperSection: step.paperSection || null,
      // Other producers the method graph weighed for this step's data, a look at the data, a step the model added.
      routes: step.routes || [],
      explore: !!step.explore,
      diagnostic: !!step.diagnostic,
      added: !!step.added,
      // A capability no layer of the method graph (nor any skill) knows: the model proposed it.
      notInGraph: !cap,
      chosen: chosen ? option(chosen) : null,
      scriptFrom: reused && reused.from !== q?.id ? reused.from : null,
      // A script borrowed from another step (same capability and method) is a copy, not this step's own.
      scriptReused: !!byMethod,
      // Who wrote the code this step runs: HydroClaw's library, or the agent (checked by scriptGuard).
      scriptSource: !script ? null : lib?.script ? 'library' : given ? 'agent' : 'agent, reused',
      alternatives: options.filter((o) => optionKey(o) !== (chosen && optionKey(chosen))).slice(0, ALTERNATIVES).map(option),
      status: !chosen ? (options.length ? 'no_runnable_option' : 'no_tool')
        : bound.missing.length ? 'needs_scope'
        : linked.waiting.length ? 'needs_upstream'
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
      : s.status === 'needs_upstream' ? `needs the results of ${s.waitingOn.join(', ')}`
      : s.status === 'no_runnable_option' ? 'its runtime is not installed'
      : 'depends on a step that was left out';
    // Left out only for want of a script: the briefs still describe it, so the agent can include it.
    if (s.status === 'needs_script') s.wantsScript = true;
    s.status = 'skipped';
  }
  // One line per left-out step, not per place it fans out over.
  const leftOut = new Map();
  for (const id of dropped) {
    const s = planSteps.find((x) => x.id === id);
    const key = `${s.baseId || s.id}\u0000${s.skipReason}`;
    leftOut.set(key, [...(leftOut.get(key) || []), s]);
  }
  for (const group of leftOut.values()) {
    const s = group[0];
    warnings.push(group.length > 1
      ? `Optional step '${s.baseId || s.id}' left out at ${group.length} places: ${s.skipReason}`
      : `Optional step '${s.id}' left out: ${s.skipReason}`);
  }

  const active = planSteps.filter((s) => s.status !== 'skipped');
  if (checkData && missingScope.size === 0) {
    for (const s of active.filter((x) => x.capability.startsWith('fetch.') && x.chosen?.kind === 'skill')) {
      s.dataAvailability = await probeAvailability(s.chosen.skill, s.params, projectPath);
      if (s.dataAvailability?.status === 'unavailable') s.status = 'data_unavailable';
    }
    // A composed plan routes around data the probe found missing, source by source (a few
    // rounds at most); a recipe keeps its sources.
    const gone = composed && rerouted.length < MAX_REROUTES
      ? active.filter((s) => s.status === 'data_unavailable' && s.params?.dataset && !rerouted.some((r) => r.id === s.params.dataset))
        .map((s) => ({ id: s.params.dataset, detail: s.dataAvailability.detail }))
      : [];
    if (gone.length) {
      try {
        return await buildPlan({ projectPath, goal, goals, prefer, avoid: [...(avoid || []), ...gone.map((g) => g.id)], explore, edits, overrides, skip, checkData, title, question: q?.id || question, rerouted: [...rerouted, ...gone] });
      } catch {
        warnings.push('No other catalog source reaches the goal for this study: choose another site (find_sites), see what covers it (find_data), or register data you have (register_dataset).');
      }
    }
  }

  const holes = [];
  for (const s of planSteps.filter((x) => x.status === 'no_tool' && !x.optional)) {
    if (holes.some((h) => h.capability === s.capability)) continue;
    holes.push({ capability: s.capability, step: s.baseId, purpose: s.purpose, notInGraph: s.notInGraph, candidates: await sourceCandidates(s.capability, s.purpose) });
  }
  // Steps that run a published model image: say so before the run, with the first download's size.
  const images = new Map();
  for (const s of active.filter((x) => x.chosen?.runtime === 'container' && x.chosen.image)) {
    const repo = s.chosen.image.split('@')[0];
    const seen = images.get(repo) || { steps: [], c: s.chosen };
    seen.steps.push(s.id);
    images.set(repo, seen);
  }
  for (const [repo, { steps: ids, c }] of images) {
    const where = c.availability === 'ready' ? 'the image is already on this machine'
      : `the first run downloads it${c.sizeGB ? ` (about ${c.sizeGB} GB)` : ''}; Settings → Environment → Containers can fetch it ahead of time`;
    warnings.push(`${ids.join(', ')} run${ids.length === 1 ? 's' : ''} in the published image ${repo}${c.publisher ? ` from ${c.publisher}` : ''}, which needs Docker, Podman or Apptainer: ${where}.`);
  }
  const blocked = active.filter((s) => !['ready'].includes(s.status));
  const status = missingScope.size ? 'needs_scope' : blocked.length ? 'blocked' : 'ready';
  const schedule = scheduleOf(active);
  const plan = {
    version: 1,
    question: q ? { id: q.id, text: q.text, kind: q.kind || 'question' } : null,
    recipe: recipe ? { id: recipe.id, title: recipe.title, question: recipe.question } : null,
    title: title || recipe?.title || (goalName ? `Plan for ${goalName}` : 'Custom analysis'),
    goal: composed ? {
      ...(goal || {}), ...(goals?.length ? { goals } : {}), ...(prefer?.length ? { prefer } : {}), ...(avoid?.length ? { avoid } : {}),
      graphCost: composed.cost, graphHoles: composed.holes, unresolved: composed.unresolved,
      ...(composed.leftOut?.length ? { leftOut: composed.leftOut } : {}), ...(rerouted.length ? { rerouted } : {}),
    } : null,
    edits: edits || null,
    createdAt: new Date().toISOString(),
    status,
    scope,
    missingScope: [...missingScope],
    waitingOn: [...new Set(active.flatMap((s) => s.waitingOn || []))],
    environment: {
      python: infra.runtimes.python.version, r: infra.runtimes.r.version, node: infra.runtimes.node.version,
      quarto: infra.tools.quarto.available ? infra.tools.quarto.version : null,
    },
    steps: planSteps,
    recipeSteps,
    holes,
    // Steps run as soon as their inputs are in, so the run takes about as long as its longest chain.
    schedule,
    estimatedSeconds: schedule.wallSeconds,
    // What the agent work on this plan is expected to cost (weighted tokens): the study's expected spend
    // is built from it (usage.js), instead of a fixed budget.
    tokenEstimate: planTokenEstimate(planSteps),
    warnings,
  };
  plan.scriptBriefs = scriptBriefs(plan, recipe);
  if (projectPath) {
    await writePlan(projectPath, plan);
    await writeQuestionFolder(projectPath, plan);
  }
  return plan;
}

const HELPERS = {
  python: 'inputs() -> dict; out(name) -> path in the step\'s folder; complete({...}) ends the script with its result (output_file plus the key numbers); fail(msg). pandas, numpy and scipy are available; list other packages in packages.',
  r: 'inputs() -> list; out(name) -> path in the step\'s folder; complete(list(...)) ends the script with its result (output_file plus the key numbers); fail(msg). jsonlite is loaded; list other packages in packages.',
  node: 'inputs(); out(name); complete({...}); fail(msg).',
};

/**
 * What an agent needs to write each script a plan is missing: the inputs its
 * script receives (with the files and columns behind references to other
 * steps), what it must write, and the method to call. Returned with the plan,
 * so a model writes the scripts in one pass instead of exploring the study.
 */
function scriptBriefs(plan, recipe) {
  const todo = plan.steps.filter((s) => s.status === 'needs_script' || s.wantsScript || (s.status === 'needs_upstream' && s.chosen?.kind === 'package' && !s.params?.script));
  if (!todo.length) return null;
  const known = Object.fromEntries([...(recipe?.steps || []), ...(recipe?.synthesis?.steps || []), ...plan.steps].map((s) => [s.baseId || s.id, s]));
  const what = (id) => {
    const s = known[id];
    if (!s) return `step ${id}'s result`;
    const contract = (s.purpose || '').match(/write (CSV|NetCDF|GeoJSON|JSON)[^;]*$/i) || (s.purpose || '').match(/\((CSV [^)]*)\)/);
    return `${id} (${contract ? contract[0] : s.purpose || s.capability})`;
  };
  const show = (v) => {
    if (typeof v === 'string') {
      const step = v.match(/^\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.]+)\}$/);
      if (step) return `path from ${what(step[1])}`;
      const every = v.match(/^\{questions\.\*\.steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.]+)\}$/);
      if (every) return `list of {question, places, value}, one per estuary/place question, value = ${what(every[1])}`;
      return JSON.stringify(v);
    }
    if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'question' in x)) {
      return `list of {question, places, value}, one per place question (e.g. ${JSON.stringify(v[0]).slice(0, 120)})`;
    }
    return JSON.stringify(v).slice(0, 160);
  };
  const runtimes = [...new Set(todo.map((s) => s.chosen?.runtime).filter(Boolean))];
  const drawsFigures = todo.some((s) => /^(figure|map)\./.test(s.capability || '') || /\b(figure|plot|map)\b/i.test(s.purpose || ''));
  // The briefs reach the agent with the plan summary, whose table gives each
  // step's purpose; a brief adds what the script receives and must write.
  const lines = [
    'Never generate, mock, simulate or substitute data or results. A script reads only the files inputs() gives it; analysis scripts make no network requests; random draws only resample the data read (bootstrap, permutation). If data are missing or do not cover the period, call fail() with the reason. HydroClaw refuses scripts that break this before they run.',
    `Scripts needed for ${plan.question?.id || 'this plan'}: ${todo.length}${todo.some((s) => s.wantsScript) ? ` (${todo.filter((s) => s.wantsScript).length} optional: assumption checks and looks at the data that run once given a script; write them too unless the user says otherwise)` : ''}. Each step's purpose is in the plan summary. Pass them in one plan_study call: {question, recipe_id, overrides: {<step>: {method: <method id>, script: <code>}}}. A script written for a step is reused by the study's other questions, so it must read its places and files from inputs(), never hard-code them.`,
    ...runtimes.map((r) => `${r} helpers: ${HELPERS[r] || HELPERS.python}`),
    ...(drawsFigures ? ['Figures: no title in the image, short panel labels (the place), every numeric axis labelled with units, no overlapping or clipped text, no data cut off (the step fails otherwise); compute in SI and show values with show()/label() (Python) or show_units()/unit_of() (R). Each quantity name fixes its SI unit: depth = rainfall or runoff depth in mm, water_depth = flow or flood depth in m, area = km², length = m, distance = km; for values in another SI unit pass it, e.g. show(a, "area", si="m²"). Cartopy maps: map_gridlines(ax, left=..., bottom=...) from hydro_style labels the degrees (outer panels only); no set_xlabel/set_ylabel.'] : []),
  ];
  // A step fanned out over places needs one script for all of them (overrides take its base id): one brief each.
  const byBase = new Map();
  for (const s of todo) byBase.set(s.baseId || s.id, [...(byBase.get(s.baseId || s.id) || []), s]);
  lines[1] = lines[1].replace(/^Scripts needed for ([^:]+): \d+( \((\d+) optional)?/, () => {
    const opt = [...byBase.values()].filter((g) => g[0].wantsScript).length;
    return `Scripts needed for ${plan.question?.id || 'this plan'}: ${byBase.size}${opt ? ` (${opt} optional` : ''}`;
  });
  for (const group of byBase.values()) {
    const s = group[0];
    const inputs = s.params?.inputs || {};
    const writes = (s.purpose || '').match(/write (CSV|NetCDF|GeoJSON|JSON)[^;]*$/i);
    const id = group.length > 1 ? `${s.baseId} (runs at ${group.length} places: one script for all; key overrides by '${s.baseId}')` : s.id;
    lines.push('', `[${id}]${s.wantsScript ? ' (optional)' : ''} ${s.chosen?.methodId} (${s.chosen?.runtime}${s.chosen?.function ? `, ${s.chosen.function}` : ''})`);
    if (writes) lines.push(`  ${writes[0]}`);
    const ins = Object.entries(inputs).map(([k, v]) => `${k} = ${show(v)}`);
    lines.push(`  inputs(): ${ins.join('; ') || 'none'}`);
    if (s.chosen?.snippet) lines.push(`  call: ${s.chosen.snippet}`);
    if (s.chosen?.packages?.length) lines.push(`  packages: ${s.chosen.packages.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * An analysis output that no figure step draws gets the figure that suits it, chosen from its
 * data type (README §2); the first rule that matches wins. from: 'input' draws the series the step
 * read (a trend table is drawn as the annual series it was fitted to); other: pairs a model output
 * with the series the step read.
 */
const RESULT_FIGURES = [
  { role: ['return_levels'], capability: 'figure.frequency', port: 'table_file' },
  { kind: ['grid'], capability: 'figure.map', port: 'file' },
  { role: ['simulated', 'prediction', 'corrected'], capability: 'figure.comparison', port: 'file', other: 'other' },
  { role: ['trend'], capability: 'figure.trend', port: 'file', from: 'input' },
  { kind: ['series'], time: ['annual'], capability: 'figure.trend', port: 'file' },
  { kind: ['series'], time: ['instant', 'subdaily', 'hourly', 'daily'], vars: ['discharge', 'stage'], capability: 'figure.hydrograph', port: 'file' },
];
const NOT_ANALYSIS = /^(fetch|figure|map|qaqc|transform|scope|geo\.fetch)\./;

function resultFigures(own, graph) {
  const isFigure = (s) => /^(figure|map)\./.test(s.capability || '');
  const drawn = new Set();
  for (const s of own.filter(isFigure)) {
    for (const d of s.dependsOn || []) drawn.add(d);
    for (const m of JSON.stringify(s.params || {}).matchAll(/\{steps\.(\w+)\./g)) drawn.add(m[1]);
  }
  const fits = (want, have) => !want || want.includes(have);
  const ids = new Set(own.map((s) => s.id));
  const added = [];
  for (const s of own) {
    if (!s.capability || isFigure(s) || NOT_ANALYSIS.test(s.capability) || drawn.has(s.id)) continue;
    const out = Object.values(graph.capabilities[s.capability]?.out || {}).map((sig) => parseType(sig, graph.aliases)).find((t) => t && t.kind !== 'figure');
    const rule = out && RESULT_FIGURES.find((r) => fits(r.kind, out.kind) && fits(r.time, out.time) && fits(r.role, out.role)
      && (!r.vars || out.vars.some((v) => r.vars.includes(v))));
    const cap = rule && graph.capabilities[rule.capability];
    const input = (JSON.stringify(s.params || {}).match(/\{steps\.\w+\.output_file\}/) || [])[0];
    const file = rule?.from === 'input' ? input : `{steps.${s.id}.output_file}`;
    if (!cap || !file || ids.has(`fig_${s.id}`)) continue;
    // A step fanned out over places gets its figure fanned out the same way (one table per figure run).
    added.push({ id: `fig_${s.id}`, capability: rule.capability, optional: true, paperSection: 'results',
      purpose: `${cap.label}: ${s.purpose || s.id}`,
      params: { [rule.port]: file, ...(rule.other && input ? { [rule.other]: input } : {}) }, dependsOn: [s.id],
      ...(s.forEach ? { forEach: s.forEach } : {}) });
  }
  return added;
}

/**
 * The assumption checks a goal plan gets (graph.js planGoal, diagnostics), for steps the agent or a recipe wrote:
 * each analysis step's assumptions (its capability's and its method's) are tested by the diagnostics the graph names,
 * on the same input and over the same places. A check already in the plan (same test on the same input) is not added
 * twice; checks are optional, so a missing tool never blocks the plan, and edits {remove} drops one.
 */
function assumptionChecks(own, graph) {
  const added = [];
  const ids = new Set(own.map((s) => s.id));
  const has = (test, port, value) => [...own, ...added].some((e) => e.capability === test && JSON.stringify((e.params || {})[port]) === JSON.stringify(value));
  for (const s of own) {
    const cap = graph.capabilities[s.capability || ''];
    if (!cap || NOT_ANALYSIS.test(s.capability) || s.diagnostic) continue;
    const firstPort = Object.keys(cap.in || {})[0];
    const input = firstPort ? (s.params || {})[firstPort] : null;
    if (input == null) continue;
    const methodId = String(s.method || '').split('@')[0];
    const methods = graph.methodsByCapability[cap.id] || [];
    const method = methods.find((m) => m.id === methodId) || methods[0];
    for (const a of new Set([...(cap.assumptions || []), ...(method?.assumptions || [])])) {
      for (const test of graph.assumptions[a]?.tests || []) {
        const tcap = graph.capabilities[test];
        if (test === cap.id || !tcap) continue;
        const testPort = Object.keys(tcap.in || {})[0];
        if (!testPort || has(test, testPort, input)) continue;
        let id = `check_${a}_${s.id}`.slice(0, 60);
        if (ids.has(id)) id = `check_${a}_${test.split('.').pop()}_${s.id}`.slice(0, 60);
        if (ids.has(id)) continue;
        ids.add(id);
        added.push({ id, capability: test, params: { [testPort]: input }, dependsOn: s.dependsOn || [], optional: true, diagnostic: true,
          paperSection: 'methods', purpose: `Check assumption '${a}' (${graph.assumptions[a].label}) for ${s.id}`,
          ...(s.forEach ? { forEach: s.forEach } : {}) });
      }
    }
  }
  return added;
}

/**
 * Steps every study gets, whatever its workflow: a map of where it is and an
 * overview of the data it used. They run with the synthesis question, or with
 * the only question, after its data is in.
 */
function standardSteps(own, synthesis, perPlace) {
  const fetchIds = (list) => list.filter((s) => s.capability?.startsWith('fetch.')).map((s) => s.id);
  const fetches = synthesis ? [] : fetchIds(own);
  return [
    { id: 'study_map', capability: 'map.study_area', standard: true, optional: true, paperSection: 'data',
      purpose: 'Map of the study area: gauges, stations and basins, with a locator', params: {}, dependsOn: [] },
    { id: 'data_overview', capability: 'figure.data_coverage', standard: true, optional: true, paperSection: 'data',
      purpose: 'Record length, coverage and gaps of every dataset', params: synthesis ? { datasets: fetchIds(perPlace).map((id) => `{questions.*.steps.${id}.output_file}`) } : {}, dependsOn: fetches },
  ];
}

export async function writePlan(projectPath, plan) {
  const file = path.join(projectPath, planFileOf(plan.question?.id || DEFAULT_QUESTION));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(plan, null, 2));
}

/** The plan of a question (the active one when no id is given), or null. */
// Saved edits and new ones: adds and removes accumulate, replacements merge per step (params too).
function mergeEdits(a, b) {
  if (!a) return b; if (!b) return a;
  const replace = { ...(a.replace || {}) };
  for (const [id, patch] of Object.entries(b.replace || {})) {
    const prev = replace[id] || {};
    replace[id] = { ...prev, ...patch, params: { ...(prev.params || {}), ...(patch.params || {}) } };
  }
  return { add: [...(a.add || []), ...(b.add || [])], remove: [...new Set([...(a.remove || []), ...(b.remove || [])])], replace };
}

export async function readPlan(projectPath, questionId) {
  try {
    const q = await resolveQuestion(projectPath, questionId);
    if (!q) return null;
    return JSON.parse(await fs.readFile(path.join(projectPath, planFileOf(q.id)), 'utf8'));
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
      claimChecks: s.claims, capability: s.capability, purpose: s.purpose, estimatedSeconds: s.chosen?.estimatedSeconds || 10,
      ...(s.node ? { node: s.node, nodeOptions: s.nodeOptions || {} } : {}),
    }));
}

/**
 * Compact text table of a plan, for agents to show the user as-is. compact (the
 * agent's plan_study result): the table keeps each step's tool and leaves the
 * reasons and alternatives to the study page, and the steps that need scripts
 * are named once, in the script briefs.
 */
export function planSummary(plan, { compact = false } = {}) {
  const lines = [`Plan${plan.question ? ` for ${plan.question.id} (${plan.question.text})` : ''}: ${plan.title} — status: ${plan.status}`];
  if (plan.waitingOn?.length) lines.push(`Uses the results of ${plan.waitingOn.join(', ')}, which are not in yet: run ${plan.waitingOn.length > 1 ? 'those questions' : 'that question'} first, then rebuild this plan.`);
  const reusedFrom = [...new Set(plan.steps.filter((s) => s.scriptFrom).map((s) => s.scriptFrom))];
  if (reusedFrom.length) lines.push(`Scripts already written for ${reusedFrom.join(', ')} are reused: ${plan.steps.filter((s) => s.scriptFrom).length} steps need no new script.`);
  const scripted = plan.steps.filter((s) => s.status === 'needs_script');
  if (scripted.length && !(compact && plan.scriptBriefs)) {
    lines.push(`Steps using an established package need a short script (see the method's snippet): ${scripted.map((s) => `${s.id} → ${s.chosen.methodId}`).join(', ')}. Pass it via plan_study overrides {step: {method, script}}.`);
  }
  if (plan.missingScope.length) lines.push(`Needs from the user: ${plan.missingScope.join(', ')}`);
  if (plan.holes?.length) {
    lines.push('', 'Missing capabilities (induce a skill from a source, or use run_method):');
    for (const h of plan.holes) {
      lines.push(`- ${h.capability} (step ${h.step})${h.notInGraph ? ': not in the method graph; add it with hydro propose_capability, then fill it with retrieve_methods'
        : h.candidates.length ? `: candidates ${h.candidates.map((c) => `${c.source} ${c.function}`).join('; ')}` : ': no candidate in registered sources'}`);
    }
  }
  lines.push('', ...(compact
    ? ['Why each tool was chosen and its alternatives: the study page, or find_tools <capability>.', '| # | Step | Tool (runtime) |', '|---|---|---|']
    : ['| # | Step | Tool (runtime) | Method | Why | Alternatives |', '|---|---|---|---|---|---|']));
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
    if (compact) lines.push(`| ${i + 1} | \`${s.baseId || s.id}\` ${s.purpose || s.label}${flag} | ${c ? tool : why} |`);
    else lines.push(`| ${i + 1} | \`${s.baseId || s.id}\` ${s.purpose || s.label}${flag} | ${tool} | ${c?.method || '—'} | ${why} | ${alts} |`);
  });
  const data = plan.steps.filter((s) => s.dataAvailability);
  if (data.length) {
    lines.push('', 'Data availability:');
    data.forEach((s) => lines.push(`- ${s.label}: ${s.dataAvailability.status}${s.dataAvailability.detail ? ` — ${s.dataAvailability.detail}` : ''}`));
  }
  const routes = plan.steps.filter((s) => s.routes?.length && s.status !== 'skipped');
  if (routes.length) {
    lines.push('', 'Other routes the method graph weighed (switch with prefer / avoid, or with edits):');
    routes.forEach((s) => lines.push(`- ${s.baseId || s.id}: ${s.routes.map((r) => r.id).join(', ')}`));
  }
  if (plan.warnings.length) lines.push('', ...plan.warnings.map((w) => `Note: ${w}`));
  const min = (sec) => Math.max(1, Math.round(sec / 60));
  const env = `Environment: ${[plan.environment.python, plan.environment.r, plan.environment.node].filter(Boolean).join(', ')}.`;
  const sch = plan.schedule;
  lines.push('', sch?.waves?.length
    ? `Runs in ${sch.waves.length} wave${sch.waves.length === 1 ? '' : 's'} (the steps of a wave run at once): ~${min(sch.wallSeconds)} min, against ~${min(sch.serialSeconds)} min one step at a time. Longest chain: ${sch.critical.join(' → ')}. ${env}`
    : `Estimated run time: ~${min(plan.estimatedSeconds)} min. ${env}`);
  if (plan.tokenEstimate) lines.push(`Expected agent cost of this analysis: ~${Math.round(plan.tokenEstimate.analysis / 1000)}K weighted tokens (${plan.tokenEstimate.steps} steps, ${plan.tokenEstimate.runs} runs); the study pauses for the user's go-ahead near its expected cost.`);
  return lines.join('\n');
}
