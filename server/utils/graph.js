/**
 * server/utils/graph.js
 * ─────────────────────
 * The method graph (compute/graph/README.md): variables, typed capabilities
 * (hyperedges from input ports to output ports), methods with package
 * implementations and validation sources, datasets (source nodes),
 * assumptions with their diagnostics, and references. Loaded in layers
 * (core, user, project); earlier layers win on id clashes.
 *
 * Provides type signatures and matching, hyperpath planning from a goal to
 * datasets, forward reachability (connectivity) and referential checks.
 * Costs of capabilities come from the caller (server/utils/capabilities.js
 * ranks implementations), so this module has no runtime dependencies.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CORE_GRAPH_DIR = path.join(__dirname, '..', '..', 'compute', 'graph');
export const USER_GRAPH_DIR = path.join(os.homedir(), '.hydroclaw', 'graph');
const BIB = path.join(__dirname, '..', '..', 'compute', 'references.bib');
const MAX_DEPTH = 8;
const MAX_EXPANSIONS = 16000;

// ── Loading ──────────────────────────────────────────────────────────────────

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function graphFiles(dir) {
  const files = [];
  for (const name of ['glue.json']) if (fs.existsSync(path.join(dir, name))) files.push(path.join(dir, name));
  const dom = path.join(dir, 'domains');
  if (fs.existsSync(dom)) {
    for (const f of fs.readdirSync(dom).filter((n) => n.endsWith('.json')).sort()) files.push(path.join(dom, f));
  }
  return files;
}

function bibKeys() {
  try {
    return new Set([...fs.readFileSync(BIB, 'utf8').matchAll(/^@\w+\{([^,\s]+)/gm)].map((m) => m[1]));
  } catch {
    return new Set();
  }
}

const cache = new Map();

/** Drop every loaded graph, after a user-layer file changed (each project's graph includes it). */
export function invalidateGraphs() {
  cache.clear();
}

/**
 * Load all layers. Returns { variables, types, capabilities, methods,
 * datasets, assumptions, references, families, domains, sources, errors }.
 * Each capability/method/dataset carries `domain`, `layer` and `file`.
 */
export function loadGraph({ projectPath, refresh = false } = {}) {
  const key = projectPath || '';
  if (!refresh && cache.has(key)) return cache.get(key);
  const layers = [{ dir: CORE_GRAPH_DIR, layer: 'core' }, { dir: USER_GRAPH_DIR, layer: 'user' }];
  if (projectPath) layers.push({ dir: path.join(projectPath, '.hydroclaw', 'graph'), layer: 'project' });

  const g = {
    variables: {}, capabilities: {}, methods: {}, datasets: {}, assumptions: {}, references: {},
    families: {}, domains: {}, types: null, aliases: {}, errors: [], bib: bibKeys(),
  };
  const put = (bag, kind, id, value, meta) => {
    if (bag[id]) {
      if (bag[id].layer === meta.layer) g.errors.push({ file: meta.file, id, error: `duplicate ${kind} id (also in ${path.basename(bag[id].file)})` });
      return;
    }
    bag[id] = { ...value, id, ...meta };
  };

  for (const { dir, layer } of layers) {
    try {
      const vars = path.join(dir, 'variables.json');
      if (fs.existsSync(vars)) for (const [id, v] of Object.entries(readJson(vars).variables || {})) put(g.variables, 'variable', id, v, { layer, file: vars, domain: 'core' });
      const types = path.join(dir, 'types.json');
      if (fs.existsSync(types)) {
        const t = readJson(types);
        if (!g.types) g.types = t;
        Object.assign(g.aliases, t.aliases || {});
        for (const [id, a] of Object.entries(t.assumptions || {})) put(g.assumptions, 'assumption', id, a, { layer, file: types, domain: 'core' });
      }
    } catch (e) {
      g.errors.push({ file: dir, error: e.message });
    }
    for (const file of graphFiles(dir)) {
      let d;
      try {
        d = readJson(file);
      } catch (e) {
        g.errors.push({ file, error: `invalid JSON: ${e.message}` });
        continue;
      }
      const domain = d.domain || path.basename(file, '.json');
      g.domains[domain] ??= { id: domain, label: d.label || domain, files: [] };
      g.domains[domain].files.push(file);
      const meta = { layer, file, domain };
      for (const [id, f] of Object.entries(d.families || {})) g.families[`${domain}/${id}`] ??= { id, domain, label: f };
      for (const [id, v] of Object.entries(d.variables || {})) put(g.variables, 'variable', id, v, meta);
      for (const [id, a] of Object.entries(d.assumptions || {})) put(g.assumptions, 'assumption', id, a, meta);
      for (const [id, c] of Object.entries(d.capabilities || {})) put(g.capabilities, 'capability', id, c, meta);
      for (const [id, m] of Object.entries(d.methods || {})) put(g.methods, 'method', id, m, meta);
      for (const [id, s] of Object.entries(d.datasets || {})) put(g.datasets, 'dataset', id, s, meta);
      for (const [id, r] of Object.entries(d.references || {})) put(g.references, 'reference', id, r, meta);
    }
  }
  g.methodsByCapability = {};
  for (const m of Object.values(g.methods)) (g.methodsByCapability[m.capability] ??= []).push(m);
  cache.set(key, g);
  return g;
}

// ── Signatures ───────────────────────────────────────────────────────────────

const SIG = /^(\$?\w+|\*)<\s*([^,>]+?)\s*,\s*([^>]+?)\s*>\[([^\]]*)\](?::(\$?\w+|\{\w+\}|\*))?$/;

/** Parse 'kind<time,space>[vars]:role' (or a legacy alias) into a type object. */
export function parseType(sig, aliases = {}) {
  if (sig && typeof sig === 'object') sig = sig.type;
  if (typeof sig !== 'string') return null;
  const s = aliases[sig] || sig;
  const m = s.trim().match(SIG);
  if (!m) return null;
  const vars = m[4].split(',').map((v) => v.trim()).filter(Boolean);
  return { kind: m[1], time: m[2], space: m[3], vars, role: m[5] };
}

export function formatType(t) {
  return `${t.kind}<${t.time},${t.space}>[${t.vars.join(',')}]${t.role ? `:${t.role}` : ''}`;
}

const isVar = (x) => typeof x === 'string' && x.startsWith('$');
const isParam = (x) => typeof x === 'string' && /^\{\w+\}$/.test(x);
const isOpen = (x) => x == null || x === '*' || isVar(x) || isParam(x);
// '!static' in a port's time: any time axis except that one (an animation needs frames).
const isNot = (x) => typeof x === 'string' && x.startsWith('!');
const notMatch = (not, have) => have == null || have === '*' || isVar(have) || isParam(have) || isNot(have) || have !== not.slice(1);

/** Port spec → { type, optional }. */
function portOf(spec, aliases) {
  const optional = !!(spec && typeof spec === 'object' && spec.optional);
  return { type: parseType(spec, aliases), optional, sig: typeof spec === 'object' ? spec.type : spec };
}

/**
 * Match a required type (a goal, concrete or partly open with '*') against a
 * port that may contain type variables ($x) and parameter parts ({p}).
 * Returns { vars, params } bindings, or null. An omitted role on the goal
 * accepts any role; an omitted role on the port means raw values.
 */
export function matchPort(goal, port, seed = {}) {
  if (!goal || !port) return null;
  const b = { vars: { ...(seed.vars || {}) }, params: { ...(seed.params || {}) } };
  const part = (g, p) => {
    if (g == null || g === '*' || p === '*') return true;
    if (isNot(g)) {
      // carry the constraint into a type variable, so the producer's own inputs keep it
      if (isVar(p)) { if (b.vars[p] === undefined) b.vars[p] = g; return b.vars[p] === g || notMatch(g, b.vars[p]); }
      return notMatch(g, p);
    }
    if (isParam(p)) {
      if (!isOpen(g)) b.params[p.slice(1, -1)] = g;
      return true;
    }
    if (isVar(p)) {
      if (b.vars[p] === undefined) {
        if (!isOpen(g)) b.vars[p] = g;
        return true;
      }
      return b.vars[p] === g || isOpen(g);
    }
    if (isOpen(g)) return true;
    return p === g;
  };
  if (!part(goal.kind, port.kind) || !part(goal.time, port.time) || !part(goal.space, port.space)) return null;
  if (goal.role != null && goal.role !== '*') {
    if (port.role == null) {
      if (!['observed', 'filled', 'flagged'].includes(goal.role)) return null;
    } else if (!part(goal.role, port.role)) return null;
  }
  // Variables: every goal variable must be provided by the port, either
  // literally or through one type variable (which binds to the set).
  const want = goal.vars.filter((v) => !isVar(v) && v !== '*');
  // A port that names no variables (a geometry, an attribute table of any columns) cannot
  // stand in for data of a variable; only an attributes goal may take its columns on trust.
  if (want.length && !port.vars.length && !(goal.role === 'attributes' && port.role === 'attributes')) return null;
  if (want.length && port.vars.length) {
    const literal = port.vars.filter((v) => !isVar(v));
    const tvars = port.vars.filter(isVar);
    const rest = want.filter((v) => !literal.includes(v));
    if (rest.length) {
      if (!tvars.length) return null;
      const bound = tvars.filter((t) => b.vars[t] !== undefined);
      const covered = new Set(bound.flatMap((t) => b.vars[t]));
      const uncovered = rest.filter((v) => !covered.has(v));
      if (uncovered.length) {
        // Distribute over the free type variables in order ([$v,$w] ← [P, PET]
        // gives $v=[P], $w=[PET]); the last free one takes the remainder.
        const free = tvars.filter((t) => b.vars[t] === undefined);
        if (!free.length) return null;
        free.forEach((t, i) => {
          const part = i < free.length - 1 ? uncovered.slice(i, i + 1) : uncovered.slice(i);
          if (part.length) b.vars[t] = part;
        });
      }
    }
  }
  return b;
}

/** Substitute bindings into a port type, leaving unbound parts open. */
export function substitute(t, b) {
  const one = (x) => {
    if (isVar(x)) return b.vars[x] !== undefined && !Array.isArray(b.vars[x]) ? b.vars[x] : '*';
    if (isParam(x)) return b.params[x.slice(1, -1)] ?? '*';
    return x;
  };
  const vars = t.vars.flatMap((v) => (isVar(v) ? (Array.isArray(b.vars[v]) ? b.vars[v] : []) : [v]));
  return { kind: one(t.kind), time: one(t.time), space: one(t.space), vars, role: t.role == null ? undefined : (one(t.role) === '*' ? undefined : one(t.role)) };
}

// ── Planning: cheapest B-hyperpath from datasets to a goal ──────────────────

// An open dataset costs less than a validated step even with the largest
// time-step term (0.5 + 0.4 < 1), so a dataset record (with its coverage check
// and citation) is chosen over a source skill that reads the same data by cost,
// not by the order producers are listed in.
// Runtimes HydroClaw has a runner for. A container is a published model image run through
// the Python runner's run_container() (compute/skills/_shared/hydroclaw.py).
export const RUNTIMES = ['python', 'r', 'node', 'container'];

const DATASET_COST = { registered: 0, open: 0.5, credential: 4, unavailable: 50 };

function datasetCost(ds, infra) {
  const auth = ds.access?.auth || 'none';
  if (auth === 'none') return DATASET_COST.open;
  const have = infra?.credentials?.[auth];
  return have ? DATASET_COST.credential : DATASET_COST.unavailable;
}

// A capability with no inputs and an open output type (fetch.coops → $k<$t,$s>[$v])
// would match any goal; such sources are reached only through the datasets
// that name them. Input-less capabilities with concrete outputs stay usable.
function isWildcardSource(cap, A) {
  if (Object.keys(cap.in || {}).length) {
    // Likewise a loader whose output variables come from none of its required inputs
    // (stac.load: items in, any variable out); a plan uses it only by naming it.
    const carried = new Set(Object.values(cap.in).map((s) => portOf(s, A)).filter((p) => !p.optional && p.type).flatMap((p) => p.type.vars.filter(isVar)));
    return Object.values(cap.out || {}).some((o) => parseType(o, A)?.vars.some((v) => isVar(v) && !carried.has(v)));
  }
  return Object.values(cap.out || {}).some((o) => {
    const t = parseType(o, A);
    return !t || [t.kind, t.time, t.space, ...t.vars].some((x) => isVar(x) || isParam(x) || x === '*');
  });
}

// Smaller downloads first when datasets tie: coarser time steps cost a little less.
const TIME_COST = { instant: 0.4, subdaily: 0.35, hourly: 0.3, daily: 0.2, monthly: 0.1, seasonal: 0.05, annual: 0.05, static: 0, event: 0.1 };

function primaryOut(cap) {
  return Object.keys(cap.out || {})[0];
}

/** Type variables of a capability's required inputs ($v, $w), in port order. */
export function inputVariables(graph, capId) {
  const cap = graph.capabilities[capId];
  if (!cap) return [];
  return [...new Set(Object.values(cap.in || {}).map((s) => portOf(s, graph.aliases))
    .filter((p) => p.type && !p.optional).flatMap((p) => p.type.vars.filter(isVar)))];
}

// A preferred source or capability is taken whenever it can serve, even one
// transform further away than the cheapest route.
const PREFER = 5;
// Distinct bindings each input of a capability tries before the capability settles
// on a combination, and how many ranked producers of a goal are kept to find them.
const LOOKAHEAD = 3;
const RANKED = 12;
const MODELLED = new Set(['simulated', 'prediction', 'tide']);
// Block statistics summarize several values per block: their input must be finer than the block.
const BLOCK_STATS = new Set(['block_max', 'block_min']);

/**
 * Plan steps that produce one goal, or several (`goals`) as one hypergraph in
 * which goals that need the same data or transform share its step.
 * @param {object} args
 * @param {object} args.graph            from loadGraph()
 * @param {string} [args.capability]     goal capability id
 * @param {string} [args.type]           goal type signature
 * @param {string[]} [args.variables]    variables to bind ($v, $w…) when the goal is generic
 * @param {string} [args.space]          space to bind ($s): point, stations, basin, region, grid
 * @param {object} [args.params]         params for the goal capability
 * @param {Array}  [args.goals]          several goals [{capability | type, variables?, params?}]
 * @param {string[]} [args.prefer]       dataset or capability ids to route through when they can serve
 * @param {string[]} [args.avoid]        dataset or capability ids never to route through
 * @param {(capId:string)=>number} args.costOf  capability cost (1 validated skill … 20 hole)
 * @param {Array} [args.registered]      project datasets [{id, path, produces: {port: sig}}]
 * @param {object} [args.infra]          { credentials: {earthdata: true, ...} }
 * @param {boolean} [args.diagnostics=true] add assumption diagnostics
 * @param {boolean} [args.explore=true]  add a look at each fetched series and a figure of each goal's result
 * @returns {{ steps, cost, holes, root, roots, unresolved }}
 */
export function planGoal({ graph, capability, type, variables = [], space, params = {}, goals, prefer = [], avoid = [], costOf, registered = [], infra, diagnostics = true, explore = true }) {
  const A = graph.aliases;
  const caps = Object.values(graph.capabilities).filter((c) => !isWildcardSource(c, A) && !avoid.includes(c.id));
  const datasets = Object.values(graph.datasets).filter((d) => !avoid.includes(d.id));
  const memo = new Map();
  let expansions = 0;
  // The variables of the goal being solved (memo entries depend on them).
  let rootVars = [];

  // An output variable ($v) that comes from a required input.
  const passesThrough = (cap, t) => t.vars.some((v) => isVar(v) && Object.values(cap.in || {})
    .some((s) => { const p = portOf(s, A); return !p.optional && p.type?.vars.includes(v); }));

  // A goal that names no role asks for data: model output and predictions from a
  // source (a dataset, or a capability with no required inputs) are used only when asked for by role.
  const asData = (goal, t) => goal.role != null || !MODELLED.has(t?.role);
  // A mask marks where something holds (significant, wet, cloudy); it has no values to compute with.
  const isMask = (goal, t) => goal.role == null && t?.role === 'mask';
  const isSource = (cap) => !Object.values(cap.in || {}).some((s) => !portOf(s, A).optional);

  // Every producer of a goal type, each with its own cost and subgoals.
  const producers = (goal) => {
    const out = [];
    for (const r of registered) {
      for (const [port, sig] of Object.entries(r.produces || {})) {
        // A project file obeys the same rules as catalog data: no model output or masks for data.
        const t = parseType(sig, A);
        if (asData(goal, t) && !isMask(goal, t) && matchPort(goal, t)) out.push({ kind: 'registered', id: r.id, port, path: r.path, cost: DATASET_COST.registered });
      }
    }
    for (const ds of datasets) {
      for (const [port, sig] of Object.entries(ds.produces || {})) {
        const t = parseType(sig, A);
        if (asData(goal, t) && !isMask(goal, t) && matchPort(goal, t)) out.push({ kind: 'dataset', id: ds.id, port, cost: datasetCost(ds, infra) + (TIME_COST[t.time] ?? 0) - (prefer.includes(ds.id) ? PREFER : 0) });
      }
    }
    for (const cap of caps) {
      for (const [port, spec] of Object.entries(cap.out || {})) {
        const t = parseType(spec, A);
        // Model output (simulated, predicted) answers a goal that names no role from no producer,
        // source or model run alike: a goal without a role asks for data.
        if (!asData(goal, t) || isMask(goal, t)) continue;
        // A vertical profile answers only a request for one, not an open kind ($k).
        if (t?.kind === 'profile' && (goal.kind == null || goal.kind === '*' || isVar(goal.kind))) continue;
        let b = matchPort(goal, t);
        // A step that passes its input's variables through keeps their role: regridded,
        // composited or area-averaged model output is still model output, observations
        // stay observations.
        if (t && t.role == null && goal.role && goal.role !== '*' && passesThrough(cap, t)) {
          b = matchPort({ ...goal, role: undefined }, t);
          if (b) b.inherit = goal.role;
        }
        if (b) out.push({ kind: 'capability', id: cap.id, port, bindings: b });
      }
    }
    return out;
  };

  // The concrete type a solved node delivers on its port.
  const deliveredType = (node) => {
    if (node.kind === 'dataset') return parseType(graph.datasets[node.id]?.produces?.[node.port], A);
    if (node.kind === 'registered') return parseType(registered.find((r) => r.id === node.id)?.produces?.[node.port], A);
    const t = parseType(graph.capabilities[node.id]?.out?.[node.port], A);
    if (!t) return null;
    const d = substitute(t, node.bindings || { vars: {}, params: {} });
    // Model output passed through a transform is still model output.
    if (d.role == null && node.bindings?.inherit) d.role = node.bindings.inherit;
    return d;
  };

  // Solve a capability given bindings: each required input becomes a subgoal.
  const solveCap = (cap, seed, depth, stack) => {
    let b = seed;
    // A parameter bound through a type (a resample's target_freq from the goal's time
    // step) must be one of the values the capability accepts: a resample to 'event'
    // is not a resample.
    for (const [k, v] of Object.entries(b.params || {})) {
      const allowed = cap.params?.[k]?.enum;
      if (allowed && !isOpen(v) && !allowed.includes(v)) return null;
    }
    // A step that sets its own output time step from a parameter (resample, block
    // maxima, composite, low-pass) aggregates: an input coarser than that step would
    // have to be disaggregated, which none of them does.
    const outType = parseType(cap.out?.[primaryOut(cap)], A);
    const timeParam = outType && isParam(outType.time) ? outType.time.slice(1, -1) : null;
    // A time step left unset runs with its declared default, so the plan reasons about that step.
    const timeDefault = timeParam ? cap.params?.[timeParam]?.default : undefined;
    if (timeParam && isOpen(b.params?.[timeParam]) && timeDefault != null) b = { ...b, params: { ...b.params, [timeParam]: timeDefault } };
    const blockStat = BLOCK_STATS.has(outType?.role);
    const targetTime = timeParam ? b.params?.[timeParam] : blockStat && outType && !isOpen(outType.time) ? outType.time : null;
    const tooCoarse = (t) => {
      // A value without a time axis (a change signal, a fitted parameter) has no steps to aggregate.
      if (t === 'static') return true;
      const have = TIME_ORDER.indexOf(t);
      const want = TIME_ORDER.indexOf(targetTime);
      return have >= 0 && want >= 0 && (blockStat ? have >= want : have > want);
    };
    // Beside a model-output input, an input with no role is the observations it is
    // compared with or corrected against (bias adjustment, evaluation), never model output.
    const againstModel = Object.values(cap.in || {}).some((s) => portOf(s, A).type?.role === 'simulated');
    const cost = costOf(cap.id) - (prefer.includes(cap.id) ? PREFER : 0);
    // A method reached upstream whose input variables its output does not carry (load
    // estimation under a yield: concentrations in, constituent_load out) works on the goal's variables.
    if (depth > 0 && rootVars.length) {
      // (Not a variable another input names: the flow beside the concentrations is not one of them.)
      const named = new Set(Object.values(cap.in || {}).flatMap((sp) => portOf(sp, A).type?.vars.filter((v) => !isVar(v)) || []));
      const usable = rootVars.filter((v) => !named.has(v));
      for (const spec of Object.values(cap.in || {})) {
        const p = portOf(spec, A);
        if (!usable.length || p.optional || !p.type?.vars.length || !p.type.vars.every(isVar)) continue;
        const open = p.type.vars.find((v) => !(Array.isArray(b.vars[v]) && b.vars[v].length));
        if (open) b = { ...b, vars: { ...b.vars, [open]: usable } };
      }
    }
    // Every variable placeholder of a required input must be known: a
    // two-variable method (copula, align) cannot run on one variable.
    for (const spec of Object.values(cap.in || {})) {
      const p = portOf(spec, A);
      if (p.optional || !p.type) continue;
      // (Ports that also name literal variables use $v only to carry extra columns.)
      if (p.type.vars.length && p.type.vars.every(isVar) && p.type.vars.some((v) => !(Array.isArray(b.vars[v]) && b.vars[v].length))) return null;
    }
    const ports = Object.entries(cap.in || {});
    if (ports.some(([, spec]) => !portOf(spec, A).type)) return null;
    // Inputs are solved in port order, and what an input delivers binds the
    // capability's open parts ($t, $s), so the inputs still to solve agree with it:
    // a correlation of annual peaks gets annual precipitation (aggregated if need
    // be), not monthly. Each input tries the cheapest producer of up to LOOKAHEAD
    // distinct bindings (producers that bind the same way leave the later inputs the
    // same problem, so only the cheapest of them can win), and the combination with
    // the lowest total wins: the cheapest data for the first input alone (annual
    // peaks) no longer forces a resampling step on the next one when daily data for
    // both costs less. The last input binds nothing later, so it takes its cheapest.
    const last = ports.length - 1;
    let best = null;
    const walk = (i, bnd, chosen, total) => {
      if (i === ports.length) {
        if (!best || total < best.cost) best = { bindings: bnd, inputs: chosen, cost: total };
        return;
      }
      const [port, spec] = ports[i];
      const p = portOf(spec, A);
      const sub = substitute(p.type, bnd);
      // Only inputs that carry the variable take the role (not the sites or the area it is read at).
      if (p.type.role == null && (bnd.inherit || againstModel) && p.type.vars.some(isVar)) sub.role = bnd.inherit || 'observed';
      const key = formatType(sub);
      if (stack.has(key)) {
        if (p.optional) walk(i + 1, bnd, chosen, total);
        return;
      }
      if (p.optional) {
        // Optional inputs are used only when the project already holds them.
        const reg = registered.flatMap((r) => Object.entries(r.produces || {}).filter(([, sig]) => matchPort(sub, parseType(sig, A))).map(([port]) => ({ kind: 'registered', id: r.id, port, path: r.path, cost: 0 })));
        walk(i + 1, bnd, reg.length ? { ...chosen, [port]: reg[0] } : chosen, total);
        return;
      }
      const s = solve(sub, depth + 1, stack);
      if (!s) return;
      const seen = new Set();
      for (const option of s.ranked || [s]) {
        const got = deliveredType(option);
        if (targetTime && got && isOpen(p.type.time) && tooCoarse(got.time)) continue;
        const bound = got ? matchPortReverse(got, p.type, bnd) : null;
        const next = bound ? { ...bound, inherit: bnd.inherit } : bnd;
        const sig = JSON.stringify(next);
        if (seen.has(sig)) continue;
        seen.add(sig);
        walk(i + 1, next, { ...chosen, [port]: option }, total + option.cost);
        if (i === last || seen.size >= LOOKAHEAD) break;
      }
    };
    walk(0, b, {}, cost);
    return best && { kind: 'capability', id: cap.id, bindings: best.bindings, inputs: best.inputs, cost: best.cost };
  };

  const solve = (goal, depth, stack) => {
    const key = formatType(goal);
    const memoKey = `${key}|${rootVars.join(',')}`;
    if (memo.has(memoKey)) return memo.get(memoKey);
    if (depth > MAX_DEPTH || ++expansions > MAX_EXPANSIONS) return null;
    const next = new Set(stack).add(key);
    const options = [];
    for (const pr of producers(goal)) {
      if (pr.kind !== 'capability') {
        options.push({ ...pr, type: key });
        continue;
      }
      const cap = graph.capabilities[pr.id];
      // An identity transform (input type equals the goal) never helps.
      const s = solveCap(cap, pr.bindings, depth, next);
      if (s) options.push({ ...s, port: pr.port, type: key });
    }
    options.sort((a, b) => a.cost - b.cost);
    // Each option keeps the others as its alternatives; the ranked list lets the
    // capability that asked for this goal weigh more than the cheapest option.
    const ranked = options.slice(0, RANKED).map((o) => ({
      ...o, alternatives: options.filter((x) => x !== o).slice(0, 3).map((x) => ({ kind: x.kind, id: x.id, cost: x.cost })),
    }));
    const best = ranked[0] ? { ...ranked[0], ranked } : null;
    // Failures are memoized too (a failure caused only by a cycle on this
    // branch may hide a path from another branch; the search stays polynomial).
    memo.set(memoKey, best);
    return best;
  };

  // The requested variables are spread over the type variables of the goal's
  // required inputs in order: correlation (file [$v], other [$w]) given
  // [discharge, precipitation] binds one each; the last takes any remainder.
  const seedFor = (cap, vars, goalParams) => {
    const seed = { vars: {}, params: { ...goalParams } };
    if (space) seed.vars.$s = space;
    const tvs = inputVariables(graph, cap.id);
    if (tvs.length && vars.length) {
      if (vars.length >= tvs.length) tvs.forEach((t, i) => { seed.vars[t] = i < tvs.length - 1 ? [vars[i]] : vars.slice(i); });
      else seed.vars[tvs[0]] = vars;
    }
    return seed;
  };
  const rootOf = (goal) => {
    expansions = 0;
    const vars = goal.variables?.length ? goal.variables : variables;
    rootVars = vars;
    if (goal.capability) {
      const cap = graph.capabilities[goal.capability];
      if (!cap) throw new Error(`Unknown capability '${goal.capability}'`);
      const root = solveCap(cap, seedFor(cap, vars, goal.params || {}), 0, new Set());
      if (root) root.port = primaryOut(cap);
      return root;
    }
    const t = parseType(goal.type, A);
    if (!t) throw new Error(`Cannot parse type '${goal.type}'`);
    if (vars.length && !t.vars.length) t.vars = vars;
    return solve(t, 0, new Set());
  };
  const found = (goals?.length ? goals : [{ capability, type, variables, params }]).map((goal) => ({ goal, root: rootOf(goal) }));
  const unresolved = found.filter((x) => !x.root).map((x) => x.goal.capability || x.goal.type);
  if (!found.some((x) => x.root)) return { steps: [], cost: Infinity, holes: [], roots: [], unresolved };

  // Flatten the trees into recipe-style steps; a node shared by several goals is emitted once.
  const steps = [];
  const holes = new Set();
  const used = new Map();
  const stepId = (capId) => {
    const base = capId.split('.').slice(-2).join('_').replace(/[^a-z0-9_]/gi, '_');
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  };
  const refOf = (node, stepIdOf) => {
    if (node.kind === 'registered') return node.path;
    const id = stepIdOf;
    const cap = node.kind === 'capability' ? graph.capabilities[node.id] : null;
    if (!cap || node.port === primaryOut(cap)) return `{steps.${id}.output_file}`;
    return `{steps.${id}.${node.port}}`;
  };
  // Other producers of the same data the search weighed: what prefer/avoid or an edit can switch to.
  const routesOf = (node) => (node.alternatives || []).filter((a) => a.id !== node.id && a.kind !== 'registered').map((a) => ({ kind: a.kind, id: a.id }));
  const emitted = new Map();
  const emit = (node) => {
    const sig = `${node.kind}:${node.id}:${JSON.stringify(node.bindings || {})}:${JSON.stringify(Object.keys(node.inputs || {}))}`;
    if (emitted.has(sig)) return emitted.get(sig);
    if (node.kind === 'registered') {
      emitted.set(sig, null);
      return null;
    }
    if (node.kind === 'dataset') {
      const ds = graph.datasets[node.id];
      const id = stepId(`fetch.${ds.id}`);
      const p = { dataset: ds.id, ...(ds.fetchParams || {}) };
      for (const k of ds.scope || []) p[k] = scopeRef(k);
      steps.push({ id, capability: ds.fetch || 'fetch', params: p, dependsOn: [], purpose: `${ds.label} (${ds.provider})`, dataset: ds.id, cost: node.cost, routes: routesOf(node) });
      emitted.set(sig, id);
      return id;
    }
    const cap = graph.capabilities[node.id];
    const params = { ...(node.bindings?.params || {}) };
    // Accumulated variables (precipitation, runoff, ET) aggregate by sum.
    if (cap.params?.agg && params.agg == null) {
      const vs = Object.values(node.bindings?.vars || {}).filter(Array.isArray).flat();
      const aggs = [...new Set(vs.map((v) => graph.variables[v]?.aggregation).filter(Boolean))];
      if (aggs.length === 1) params.agg = aggs[0];
    }
    const dependsOn = [];
    for (const [port, child] of Object.entries(node.inputs || {})) {
      const cid = emit(child);
      params[port] = refOf(child, cid);
      if (cid) dependsOn.push(cid);
    }
    const id = stepId(cap.id);
    if (costOf(cap.id) >= 20) holes.add(cap.id);
    steps.push({ id, capability: cap.id, params, dependsOn: [...new Set(dependsOn)], purpose: cap.label, produces: formatType(substitute(portOf(cap.out[primaryOut(cap)], A).type, node.bindings || { vars: {}, params: {} })), routes: routesOf(node) });
    emitted.set(sig, id);
    return id;
  };
  const roots = found.filter((x) => x.root).map((x) => ({ node: x.root, id: emit(x.root) }));

  // Assumption diagnostics: run each test on the same primary input.
  if (diagnostics) {
    const extra = [];
    for (const step of steps.filter((s) => graph.capabilities[s.capability])) {
      const cap = graph.capabilities[step.capability];
      const methods = graph.methodsByCapability[cap.id] || [];
      const names = new Set([...(cap.assumptions || []), ...(methods[0]?.assumptions || [])]);
      const firstPort = Object.keys(cap.in || {})[0];
      if (!firstPort || !step.params[firstPort]) continue;
      for (const a of names) {
        for (const test of graph.assumptions[a]?.tests || []) {
          if (test === cap.id || !graph.capabilities[test]) continue;
          const testPort = Object.keys(graph.capabilities[test].in || {})[0];
          const taken = (x) => extra.some((e) => e.id === x) || steps.some((e) => e.id === x);
          let id = `check_${a}_${step.id}`.slice(0, 60);
          if (taken(id)) id = `check_${a}_${test.split('.').pop()}_${step.id}`.slice(0, 60);
          // One run of a test per input: a goal that is itself the test (a trend analysis) serves as the check.
          if ([...extra, ...steps].some((e) => e.capability === test && e.params[testPort] === step.params[firstPort])) continue;
          extra.push({
            id, capability: test, params: { [testPort]: step.params[firstPort] },
            dependsOn: step.dependsOn, optional: true, diagnostic: true,
            purpose: `Check assumption '${a}' (${graph.assumptions[a].label}) for ${step.id}`,
          });
        }
      }
    }
    steps.push(...extra);
  }

  if (explore) {
    // A look at each fetched series before it is modelled; it runs as soon as its data is in.
    const look = graph.capabilities['figure.timeseries'] && !avoid.includes('figure.timeseries');
    for (const s of look ? steps.filter((x) => x.dataset) : []) {
      const ds = graph.datasets[s.dataset];
      if (!Object.values(ds?.produces || {}).some((sig) => parseType(sig, A)?.kind === 'series')) continue;
      steps.push({
        id: `look_${s.id}`.slice(0, 60), capability: 'figure.timeseries', params: { files: [`{steps.${s.id}.output_file}`] },
        dependsOn: [s.id], optional: true, explore: true,
        purpose: `Look at ${ds.label} before it is modelled: the record, its gaps and its seasonality`,
      });
    }
    // A figure of each goal's result: a figure capability made for its type
    // (return levels → frequency curve) before a generic one.
    for (const r of roots) {
      const cap = r.node.kind === 'capability' ? graph.capabilities[r.node.id] : null;
      if (!cap || !r.id || cap.id.startsWith('figure.') || cap.id.startsWith('map.') || steps.some((s) => s.id === `fig_${r.id}`.slice(0, 60))) continue;
      const outT = substitute(portOf(cap.out[primaryOut(cap)], A).type, r.node.bindings || { vars: {}, params: {} });
      const fits = Object.values(graph.capabilities)
        .filter((f) => f.id.startsWith('figure.') && !avoid.includes(f.id))
        .map((f) => {
          const req = Object.entries(f.in || {}).filter(([, s]) => !portOf(s, A).optional);
          const p = req.length === 1 ? portOf(req[0][1], A).type : null;
          if (!p || !matchPortReverse(outT, p, { vars: {}, params: {} })) return null;
          // A map draws grids and geometries; a figure for any kind (multipanel) is the model's call.
          const fit = (p.role != null ? 2 : 0) + (isOpen(p.kind) ? 0 : 1) + (f.id === 'figure.map' && ['grid', 'geometry'].includes(outT.kind) ? 1 : 0);
          return fit ? { f, port: req[0][0], fit: fit + (prefer.includes(f.id) ? 4 : 0) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => b.fit - a.fit);
      if (!fits.length) continue;
      const { f, port } = fits[0];
      const value = refOf(r.node, r.id);
      steps.push({
        id: `fig_${r.id}`.slice(0, 60), capability: f.id, params: { [port]: port === 'files' ? [value] : value },
        dependsOn: [r.id], optional: true, explore: true, purpose: `${f.label} of ${cap.label.toLowerCase()}`,
      });
    }
  }
  return { steps, cost: roots.reduce((t, r) => t + r.node.cost, 0), holes: [...holes], root: roots[0]?.id, roots: roots.map((r) => r.id), unresolved };
}

function scopeRef(key) {
  const map = {
    site: '{scope.site}', station: '{scope.site}', sites: '{scope.sites}', stations: '{scope.stations}',
    bbox: '{scope.bbox}', lat: '{scope.lat}', lon: '{scope.lon}', point: '{scope.lat},{scope.lon}',
    start: '{scope.period.start?}', end: '{scope.period.end?}', period: '{scope.period}',
    huc: '{scope.huc}', basin: '{scope.site}', region: '{scope.bbox}',
  };
  return map[key] || `{scope.${key}}`;
}

// ── Connectivity ─────────────────────────────────────────────────────────────

/**
 * Forward closure from source datasets: a capability fires when every
 * required input matches some reachable type. Returns reachable and
 * unreachable capability ids. `auth` limits sources ('none' = open only).
 */
export function connectivity(graph, { auth = 'any' } = {}) {
  const A = graph.aliases;
  const reach = new Map();
  for (const ds of Object.values(graph.datasets)) {
    if (auth === 'none' && (ds.access?.auth || 'none') !== 'none') continue;
    for (const sig of Object.values(ds.produces || {})) {
      const t = parseType(sig, A);
      if (t) reach.set(formatType(t), t);
    }
  }
  const fired = new Set();
  const usedFetch = new Set(Object.values(graph.datasets).filter((ds) => auth !== 'none' || (ds.access?.auth || 'none') === 'none').map((ds) => ds.fetch));
  for (let round = 0; round < 12; round++) {
    let grew = false;
    for (const cap of Object.values(graph.capabilities)) {
      if (isWildcardSource(cap, A)) {
        if (usedFetch.has(cap.id)) fired.add(cap.id);
        else if (!fired.has(cap.id) && Object.keys(cap.in || {}).length) {
          // A loader with inputs (stac.load: items in, any variable out) is reachable when its
          // required inputs are; it adds no types, since its variables come from the plan.
          const req = Object.values(cap.in).map((s) => portOf(s, A)).filter((p) => !p.optional);
          const types = [...reach.values()];
          if (req.length && req.every((p) => p.type && types.some((t) => matchPortReverse(t, p.type, { vars: {}, params: {} })))) { fired.add(cap.id); grew = true; }
        }
        continue;
      }
      const ins = Object.values(cap.in || {}).map((s) => portOf(s, A)).filter((p) => !p.optional);
      if (ins.some((p) => !p.type)) continue;
      // Consistent bindings over all required ports (depth-first, bounded),
      // so multi-input hyperedges (e.g. align P with PET) combine different types.
      const bindings = [];
      const types = [...reach.values()];
      const cands = ins.map((p) => types.filter((t) => matchPortReverse(t, p.type, { vars: {}, params: {} })).slice(0, 150));
      if (cands.some((c) => !c.length)) continue;
      const dfs = (i, b) => {
        if (bindings.length >= 40) return;
        if (i === ins.length) { bindings.push(b); return; }
        for (const t of cands[i]) {
          const m = matchPortReverse(t, ins[i].type, b);
          if (m) dfs(i + 1, m);
          if (bindings.length >= 40) return;
        }
      };
      dfs(0, { vars: {}, params: {} });
      if (!bindings.length) continue;
      if (!fired.has(cap.id)) { fired.add(cap.id); grew = true; }
      for (const b of bindings) for (const spec of Object.values(cap.out || {})) {
        const t = parseType(spec, A);
        if (!t) continue;
        const s = substitute(t, b);
        const k = formatType(s);
        if (!reach.has(k) && reach.size < 5000) { reach.set(k, s); grew = true; }
      }
    }
    if (!grew) break;
  }
  const all = Object.keys(graph.capabilities);
  return { reachable: [...fired], unreachable: all.filter((id) => !fired.has(id)), types: reach.size };
}

// A concrete available type `t` satisfies an input port `p` (with variables).
function matchPortReverse(t, p, seed) {
  const b = { vars: { ...seed.vars }, params: { ...seed.params } };
  const part = (have, want) => {
    if (want === '*' || isParam(want) || have === '*') return true;
    if (isNot(want)) return notMatch(want, have);
    if (isVar(want)) {
      if (b.vars[want] === undefined) { b.vars[want] = have; return true; }
      return b.vars[want] === have;
    }
    return want === have;
  };
  if (!part(t.kind, p.kind) || !part(t.time, p.time) || !part(t.space, p.space)) return null;
  if (p.role != null && p.role !== '*' && !part(t.role ?? 'observed', p.role)) return null;
  const literal = p.vars.filter((v) => !isVar(v));
  if (literal.some((v) => !t.vars.includes(v))) return null;
  const tv = p.vars.find(isVar);
  if (tv) {
    const restVars = t.vars.filter((v) => !literal.includes(v));
    if (b.vars[tv] === undefined) b.vars[tv] = restVars;
    else if (Array.isArray(b.vars[tv]) && restVars.length && b.vars[tv].some((v) => !restVars.includes(v))) return null;
  }
  return b;
}

// ── Browsing links ───────────────────────────────────────────────────────────
// The planner matches loosely because the goal binds the open parts. Browsing
// has no goal, so a link is listed only when it holds without type variables:
// the port names its variables (or is a geometry) and the producer supplies
// them literally. A port that names no variable ([$v], a table or grid of
// anything) is generic: any series fills it, so its producers are not listed.
const literalVars = (t) => t.vars.filter((v) => !isOpen(v));
const isGenericPort = (p) => !literalVars(p).length && !(p.kind === 'geometry' && !p.vars.length);
const specificLink = (t, p) => !isGenericPort(p) && (isOpen(p.kind) || t.kind === p.kind)
  && literalVars(p).every((v) => literalVars(t).includes(v));

// A shared transform (point extraction, resampling, merging) can turn t into p:
// t holds p's named variables at the same or a finer time step (aggregation,
// never disaggregation) and with the role the port asks for (an unnamed role
// accepts any, as in planning).
const TIME_ORDER = ['instant', 'subdaily', 'hourly', 'daily', 'monthly', 'seasonal', 'annual'];
const bridges = (t, p) => {
  const want = literalVars(p);
  if (!want.length || !want.every((v) => literalVars(t).includes(v))) return false;
  const a = TIME_ORDER.indexOf(t.time);
  const b = TIME_ORDER.indexOf(p.time);
  if (a >= 0 && b >= 0 && a > b) return false;
  return isOpen(p.role) || t.role === p.role;
};

// ── Checks ───────────────────────────────────────────────────────────────────

/** Referential checks over the whole graph (or one domain). */
export function lintGraph(graph, { domain } = {}) {
  const errors = [...graph.errors];
  const warnings = [];
  const T = graph.types || { kinds: {}, time: [], space: [], roles: {} };
  const kinds = new Set(Object.keys(T.kinds));
  const times = new Set(T.time);
  const spaces = new Set(T.space);
  const roles = new Set(Object.keys(T.roles));
  const inScope = (x) => !domain || x.domain === domain;
  const refOk = (k) => graph.bib.has(k) || graph.references[k];

  const checkSig = (where, spec) => {
    const sig = spec && typeof spec === 'object' ? spec.type : spec;
    const t = parseType(sig, graph.aliases);
    if (!t) return errors.push({ where, error: `unparseable type '${sig}'` });
    const okPart = (x, set) => x === '*' || isVar(x) || isParam(x) || set.has(x) || (isNot(x) && set.has(x.slice(1)));
    if (!okPart(t.kind, kinds)) errors.push({ where, error: `unknown kind '${t.kind}' in ${sig}` });
    if (!okPart(t.time, times)) errors.push({ where, error: `unknown time '${t.time}' in ${sig}` });
    if (!okPart(t.space, spaces)) errors.push({ where, error: `unknown space '${t.space}' in ${sig}` });
    if (t.role && !okPart(t.role, roles)) errors.push({ where, error: `unknown role '${t.role}' in ${sig}` });
    for (const v of t.vars) if (!isVar(v) && v !== '*' && !graph.variables[v]) errors.push({ where, error: `unknown variable '${v}' in ${sig}` });
  };

  for (const cap of Object.values(graph.capabilities).filter(inScope)) {
    const w = `capability ${cap.id}`;
    if (!cap.label) warnings.push({ where: w, warning: 'no label' });
    if (!cap.out || !Object.keys(cap.out).length) errors.push({ where: w, error: 'no output ports' });
    for (const [p, s] of Object.entries(cap.in || {})) checkSig(`${w} in.${p}`, s);
    for (const [p, s] of Object.entries(cap.out || {})) checkSig(`${w} out.${p}`, s);
    for (const a of cap.assumptions || []) if (!graph.assumptions[a]) errors.push({ where: w, error: `unknown assumption '${a}'` });
    if (!(graph.methodsByCapability[cap.id] || []).length && !cap.id.startsWith('fetch')) warnings.push({ where: w, warning: 'no methods' });
  }
  for (const m of Object.values(graph.methods).filter(inScope)) {
    const w = `method ${m.id}`;
    if (!graph.capabilities[m.capability]) errors.push({ where: w, error: `unknown capability '${m.capability}'` });
    if (!m.procedure) warnings.push({ where: w, warning: 'no procedure' });
    for (const r of m.references || []) if (!refOk(r)) errors.push({ where: w, error: `unknown reference '${r}'` });
    for (const a of m.assumptions || []) if (!graph.assumptions[a]) errors.push({ where: w, error: `unknown assumption '${a}'` });
    for (const i of m.implementations || []) {
      if (!RUNTIMES.includes(i.runtime)) errors.push({ where: w, error: `unknown runtime '${i.runtime}' (HydroClaw runs ${RUNTIMES.join(', ')})` });
      if (!i.package || !i.function) errors.push({ where: w, error: 'implementation needs package and function' });
      if (i.runtime === 'container' && !/^[\w.\-/:]+(@sha256:[0-9a-f]{64})?$/.test(i.image || '')) errors.push({ where: w, error: 'a container implementation needs image: the published image as repository:tag, pinned with @sha256:<digest> when known' });
    }
    // A method may be implemented by a HydroClaw skill instead of a package function.
    if (m.skill && !fs.existsSync(path.join(CORE_GRAPH_DIR, '..', 'skills', m.skill, 'skill.json'))) errors.push({ where: w, error: `unknown skill '${m.skill}'` });
    if (!(m.implementations || []).length && !m.skill) warnings.push({ where: w, warning: 'hole: no implementation' });
  }
  for (const ds of Object.values(graph.datasets).filter(inScope)) {
    const w = `dataset ${ds.id}`;
    for (const [p, s] of Object.entries(ds.produces || {})) checkSig(`${w} produces.${p}`, s);
    if (!ds.fetch || !graph.capabilities[ds.fetch]) errors.push({ where: w, error: `unknown fetch capability '${ds.fetch}'` });
    if (!ds.access?.url) warnings.push({ where: w, warning: 'no access url' });
    for (const r of ds.references || []) if (!refOk(r)) errors.push({ where: w, error: `unknown reference '${r}'` });
  }
  for (const a of Object.values(graph.assumptions).filter(inScope)) {
    for (const t of a.tests || []) if (!graph.capabilities[t]) errors.push({ where: `assumption ${a.id}`, error: `unknown test capability '${t}'` });
  }
  for (const r of Object.values(graph.references).filter(inScope)) {
    if (!r.doi && !r.url) errors.push({ where: `reference ${r.id}`, error: 'needs a doi or url' });
    if (!r.cite) warnings.push({ where: `reference ${r.id}`, warning: 'no cite text' });
  }
  return { errors, warnings };
}

// ── Contributions ────────────────────────────────────────────────────────────

const ID = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
const VALIDATION_KINDS = ['check_values', 'package_tests', 'published', 'cross_implementation'];

/**
 * Every variable a port names is produced by a dataset or another capability
 * in a form a shared transform can bring to the port (bridges); a geometry
 * port needs some geometry. The transforms are generic and so cannot count as
 * producers themselves.
 */
function hasProducer(graph, p, selfId) {
  const A = graph.aliases;
  const outs = [
    ...Object.values(graph.datasets).flatMap((d) => Object.values(d.produces || {})),
    ...Object.values(graph.capabilities).filter((c) => c.id !== selfId).flatMap((c) => Object.values(c.out || {})),
  ].map((s) => parseType(s, A)).filter(Boolean);
  const want = literalVars(p);
  if (!want.length) return outs.some((t) => t.kind === p.kind);
  // Each variable on its own: several sources can be merged into one input.
  return want.every((v) => outs.some((t) => bridges(t, { ...p, vars: [v] })));
}

/**
 * What a contributed capability, method or variable must state before it
 * enters the shared graph, on top of lintGraph (CONTRIBUTING.md). Applied to
 * new ids only: a pull request's additions, or a project layer's proposals.
 * A capability's methods are checked with it.
 */
export function checkContribution(graph, { capabilities = [], methods = [], variables = [] } = {}) {
  const errors = [];
  const warnings = [];
  const A = graph.aliases;
  const err = (where, error) => errors.push({ where, error });
  const methodIds = new Set(methods);
  for (const id of capabilities) {
    const cap = graph.capabilities[id];
    const w = `capability ${id}`;
    if (!cap) { err(w, 'not found'); continue; }
    if (!ID.test(id)) err(w, 'id must be dotted lower case, e.g. sst.marine_heatwaves');
    if (!cap.label) err(w, 'needs a label');
    if (!cap.family) err(w, 'needs a family');
    else if (!graph.families[`${cap.domain}/${cap.family}`]) err(w, `unknown family '${cap.family}' in domain ${cap.domain}`);
    const ins = Object.entries(cap.in || {}).map(([k, s]) => [k, portOf(s, A)]);
    const outVars = new Set(Object.values(cap.out || {}).flatMap((s) => parseType(s, A)?.vars.filter(isVar) || []));
    for (const [k, p] of ins) {
      if (!p.type || p.optional) continue;
      if (isGenericPort(p.type)) {
        // Generic inputs belong to transforms: the variable passes through to an output.
        if (cap.domain !== 'glue' && !p.type.vars.some((v) => outVars.has(v))) err(w, `in.${k} (${p.sig}) names no variable and passes none to an output; name the variables it needs`);
      } else if (!cap.needs_data && !hasProducer(graph, p.type, id)) {
        err(w, `no dataset or capability produces in.${k} (${p.sig}); add one, or name the missing source in needs_data`);
      }
    }
    // Type variables in outputs come from the inputs; sources (no inputs) are typed by their datasets.
    if (ins.length) {
      const bound = new Set(ins.flatMap(([, p]) => (p.type ? [p.type.kind, p.type.time, p.type.space, ...p.type.vars].filter(isVar) : [])));
      for (const [k, s] of Object.entries(cap.out || {})) {
        const t = parseType(s, A);
        for (const v of t ? [t.kind, t.time, t.space, ...t.vars].filter(isVar) : []) if (!bound.has(v)) err(w, `out.${k} uses ${v}, which no input binds`);
      }
    }
    const ms = graph.methodsByCapability[id] || [];
    if (!ms.length) err(w, 'needs at least one method');
    for (const m of ms) methodIds.add(m.id);
  }
  for (const id of methodIds) {
    const m = graph.methods[id];
    const w = `method ${id}`;
    if (!m) { err(w, 'not found'); continue; }
    if (!m.label) err(w, 'needs a label');
    if (!m.procedure || m.procedure.trim().split(/\s+/).length < 15) err(w, 'procedure must state the rules the method follows, in a few sentences');
    if (!(m.references || []).length) err(w, 'needs at least one reference');
    for (const r of m.references || []) {
      if (!graph.bib.has(r) && graph.references[r] && !graph.references[r].doi) warnings.push({ where: w, warning: `reference '${r}' has no DOI; it is checked by hand before it is cited` });
    }
    if (!(m.validation || []).length) err(w, `needs validation: where reference values come from (${VALIDATION_KINDS.join(', ')})`);
    for (const v of m.validation || []) {
      if (!VALIDATION_KINDS.includes(v.kind)) err(w, `validation kind '${v.kind}' is not one of ${VALIDATION_KINDS.join(', ')}`);
      if (!v.source) err(w, 'each validation entry needs a source');
    }
    if (!(m.implementations || []).length && !m.skill) warnings.push({ where: w, warning: 'no implementation: a hole until a package function or skill is added' });
  }
  for (const id of variables) {
    const v = graph.variables[id];
    const w = `variable ${id}`;
    if (!v) { err(w, 'not found'); continue; }
    if (!/^[a-z][a-z0-9_]*$/.test(id)) err(w, 'id must be lower case with underscores');
    if (!v.label) err(w, 'needs a label');
    if (!v.units) err(w, 'needs canonical units (UDUNITS, e.g. "m3 s-1"; "1" when dimensionless)');
    if (!v.cf) warnings.push({ where: w, warning: 'no CF standard name; give one when it exists' });
  }
  return { errors, warnings };
}

/** Counts per domain: capabilities, methods, implementations, holes, datasets. */
export function graphStats(graph) {
  const per = {};
  const row = (d) => (per[d] ??= { capabilities: 0, methods: 0, implementations: 0, holes: 0, datasets: 0, runtimes: new Set(), packages: new Set() });
  for (const c of Object.values(graph.capabilities)) row(c.domain).capabilities++;
  for (const m of Object.values(graph.methods)) {
    const r = row(m.domain);
    r.methods++;
    const impls = m.implementations || [];
    r.implementations += impls.length + (m.skill ? 1 : 0);
    if (!impls.length && !m.skill) r.holes++;
    for (const i of impls) { r.runtimes.add(i.runtime); r.packages.add(`${i.runtime}:${i.package}`); }
  }
  for (const d of Object.values(graph.datasets)) row(d.domain).datasets++;
  const out = Object.fromEntries(Object.entries(per).map(([d, r]) => [d, { ...r, runtimes: [...r.runtimes], packages: r.packages.size }]));
  const packages = new Set(Object.values(graph.methods).flatMap((m) => (m.implementations || []).map((i) => `${i.runtime}:${i.package}`)));
  return {
    domains: out,
    totals: {
      domains: Object.keys(graph.domains).length,
      variables: Object.keys(graph.variables).length,
      capabilities: Object.keys(graph.capabilities).length,
      methods: Object.keys(graph.methods).length,
      implementations: Object.values(graph.methods).reduce((n, m) => n + (m.implementations || []).length, 0),
      packages: packages.size,
      datasets: Object.keys(graph.datasets).length,
      references: Object.keys(graph.references).length,
      validationCases: Object.values(graph.methods).reduce((n, m) => n + (m.validation || []).length, 0),
    },
  };
}

/** Compact description of one capability for agents: ports, methods, datasets that feed it. */
export function describeCapability(graph, id) {
  const cap = graph.capabilities[id];
  if (!cap) return null;
  const A = graph.aliases;
  const sig = (s) => (typeof s === 'object' ? `${s.type}${s.optional ? ' (optional)' : ''}` : s);
  // Downstream uses: same domain first, then other domains, then shared transforms.
  const rank = (c) => (c.domain === cap.domain ? 0 : c.domain === 'glue' ? 2 : 1);
  const outs = Object.values(cap.out || {}).map((o) => parseType(o, A)).filter(Boolean);
  const consumers = Object.values(graph.capabilities).filter((c) => c.id !== id)
    .map((c) => ({ c, ports: Object.values(c.in || {}).map((s) => portOf(s, A).type).filter(Boolean) }));
  const fills = ({ ports }, test) => ports.some((p) => outs.some((t) => matchPortReverse(t, p, { vars: {}, params: {} }) && test(t, p)));
  const specific = consumers.filter((x) => fills(x, specificLink));
  // Analyses that take any series (trend tests, composites, bias adjustment) are reported apart.
  const generic = consumers.filter((x) => !specific.includes(x) && fills(x, (t, p) => !isOpen(t.kind) && isGenericPort(p)));
  const ids = (xs) => xs.map((x) => x.c).sort((a, b) => rank(a) - rank(b)).map((c) => c.id);
  const fedBy = upstreamOf(graph, cap);
  const feeds = ids(specific).slice(0, 15);
  const feedsGeneric = ids(generic);
  const assumptions = (cap.assumptions || []).map((a) => ({ id: a, label: graph.assumptions[a]?.label || null, tests: graph.assumptions[a]?.tests || [] }));
  const named = [...feeds, ...feedsGeneric, ...fedBy.capabilities, ...fedBy.transforms, ...assumptions.flatMap((a) => a.tests)];
  return {
    id, label: cap.label, domain: cap.domain, family: cap.family, layer: cap.layer, status: cap.status || null,
    in: Object.fromEntries(Object.entries(cap.in || {}).map(([k, v]) => [k, sig(v)])),
    out: Object.fromEntries(Object.entries(cap.out || {}).map(([k, v]) => [k, sig(v)])),
    params: cap.params || {},
    // how to use it: choosing a method, checks, what to report, pitfalls, methods not in the graph yet
    guidance: cap.guidance || null,
    assumptions,
    methods: (graph.methodsByCapability[id] || []).map((m) => ({
      id: m.id, label: m.label, procedure: m.procedure, references: m.references || [],
      // when to choose this method over the capability's other methods
      when: m.when || null,
      // assumptions of this method beyond the capability's, with the diagnostics that test them
      assumptions: (m.assumptions || []).map((a) => ({ id: a, label: graph.assumptions[a]?.label || null, tests: graph.assumptions[a]?.tests || [] })),
      citations: citationsOf(graph, m.references),
      // a method run by a skill (e.g. FluxCell through hydro-flood-simulation) is implemented by it
      implementations: [...(m.implementations || []).map((i) => `${i.runtime}:${i.function}`), ...(m.skill ? [`skill:${m.skill}`] : [])],
      validation: (m.validation || []).map((v) => `${v.kind}: ${v.source}`),
    })),
    feeds,
    /** Every specific use, for the map (feeds stops at 15). */
    feedsAll: ids(specific),
    feedsGeneric,
    fedBy,
    /** Labels of the capabilities named above. */
    labels: Object.fromEntries(named.filter((c) => graph.capabilities[c]).map((c) => [c, graph.capabilities[c].label])),
  };
}

/** Reference keys as the citation, DOI or URL the graph holds for each. */
function citationsOf(graph, keys = []) {
  return keys.map((k) => ({ id: k, cite: graph.references[k]?.cite || null, url: graph.references[k]?.url || null }));
}

/** One dataset: who provides it, what it produces, where it is read from, and its citation. */
export function describeDataset(graph, id) {
  const d = graph.datasets[id];
  if (!d) return null;
  return {
    id, label: d.label, provider: d.provider || null, produces: d.produces || {}, coverage: d.coverage || null,
    access: d.access ? { protocol: d.access.protocol, url: d.access.url } : null, license: d.license || null,
    fetch: d.fetch || null, citations: citationsOf(graph, d.references),
    // caveats an agent must know before using the data (units, timing, credentials, known breaks)
    notes: d.notes || [],
  };
}

/**
 * Capabilities and datasets whose outputs can fill one of a capability's input
 * ports (one hop upstream). Generic ports are returned as signatures only;
 * bridged lists datasets that hold a port's variables in another form (a grid
 * for a series, hourly for daily), reached through a shared transform.
 */
function upstreamOf(graph, cap) {
  const A = graph.aliases;
  const all = Object.values(cap.in || {}).map((s) => portOf(s, A)).filter((p) => p.type);
  const ports = all.filter((p) => !isGenericPort(p.type));
  const types = (o) => Object.values(o || {}).map((s) => parseType(typeof s === 'object' ? s.type : s, A)).filter(Boolean);
  // Strict: the producer's concrete output fills the port (as in connectivity).
  const strict = (t) => ports.some((p) => matchPortReverse(t, p.type, { vars: {}, params: {} }) && specificLink(t, p.type));
  // Planner direction: the port is the goal, so open-typed transforms qualify.
  const open = (t) => ports.some((p) => matchPort(p.type, t));
  const others = Object.values(graph.capabilities).filter((c) => c.id !== cap.id && Object.keys(c.in || {}).length);
  const direct = Object.values(graph.datasets).filter((d) => types(d.produces).some((t) => ports.some((p) => matchPort(p.type, t) && specificLink(t, p.type))));
  const holds = (t) => ports.some((p) => !p.optional && bridges(t, p.type));
  return {
    capabilities: others.filter((c) => c.domain !== 'glue' && types(c.out).some(strict)).map((c) => c.id).slice(0, 12),
    transforms: others.filter((c) => c.domain === 'glue' && types(c.out).some(open)).map((c) => c.id).slice(0, 8),
    datasets: direct.map((d) => d.id).slice(0, 12),
    bridged: Object.values(graph.datasets).filter((d) => !direct.includes(d) && types(d.produces).some(holds)).map((d) => d.id).slice(0, 12),
    generic: all.filter((p) => isGenericPort(p.type)).map((p) => formatType(p.type)),
  };
}

/** Domains → capabilities with method, implementation, hole and validation counts, for browsing. */
export function graphIndex(graph) {
  const domains = {};
  for (const c of Object.values(graph.capabilities)) {
    const ms = graph.methodsByCapability[c.id] || [];
    (domains[c.domain] ??= []).push({
      id: c.id, label: c.label, family: c.family, familyLabel: graph.families[`${c.domain}/${c.family}`]?.label || c.family,
      layer: c.layer, status: c.status || null,
      methods: ms.length,
      implementations: ms.reduce((n, m) => n + (m.implementations || []).length + (m.skill ? 1 : 0), 0),
      holes: ms.filter((m) => !(m.implementations || []).length && !m.skill).length,
      validated: ms.filter((m) => (m.validation || []).length).length,
    });
  }
  return Object.entries(domains).map(([id, caps]) => ({
    id, label: graph.domains[id]?.label || id,
    capabilities: caps.sort((a, b) => String(a.family).localeCompare(String(b.family)) || a.id.localeCompare(b.id)),
  }));
}

/** Datasets as typed sources, for the planner and the UI. */
export function listGraphDatasets(graph, { detail = false } = {}) {
  if (!detail) return Object.values(graph.datasets).map((d) => ({ id: d.id, label: d.label, provider: d.provider, domain: d.domain, produces: d.produces, auth: d.access?.auth || 'none', fetch: d.fetch }));
  // For the Data page: coverage, access and the capabilities each dataset can feed directly.
  const A = graph.aliases;
  const consumers = Object.values(graph.capabilities).filter((c) => Object.keys(c.in || {}).length)
    .map((c) => ({ c, ports: Object.values(c.in).map((s) => portOf(s, A).type).filter(Boolean) }));
  return Object.values(graph.datasets).map((d) => {
    const types = Object.values(d.produces || {}).map((s) => parseType(typeof s === 'object' ? s.type : s, A)).filter(Boolean);
    const feeds = consumers.filter(({ c, ports }) => c.domain !== 'glue'
      && types.some((t) => ports.some((p) => matchPortReverse(t, p, { vars: {}, params: {} }) && specificLink(t, p))))
      .sort((a, b) => (a.c.domain !== d.domain) - (b.c.domain !== d.domain))
      .map(({ c }) => ({ id: c.id, label: c.label }));
    return {
      id: d.id, label: d.label, provider: d.provider, domain: d.domain, produces: d.produces, scope: d.scope || [],
      coverage: d.coverage || null, license: d.license || null, auth: d.access?.auth || 'none', url: d.access?.url || null, notes: d.notes || [],
      fetch: d.fetch, feeds: feeds.slice(0, 12), feedsCount: feeds.length,
    };
  });
}

/** Every capability → capability link where an output of the first fills an input of the second (strict typing, as in connectivity). */
export function capabilityEdges(graph) {
  const A = graph.aliases;
  const caps = Object.values(graph.capabilities);
  const outs = new Map(caps.map((c) => [c.id, Object.values(c.out || {}).map((s) => parseType(typeof s === 'object' ? s.type : s, A)).filter(Boolean)]));
  const edges = [];
  for (const to of caps) {
    const ports = Object.values(to.in || {}).map((s) => portOf(s, A).type).filter(Boolean);
    for (const from of caps) {
      if (from.id === to.id) continue;
      if (outs.get(from.id).some((t) => ports.some((p) => matchPortReverse(t, p, { vars: {}, params: {} })))) edges.push([from.id, to.id]);
    }
  }
  return edges;
}
