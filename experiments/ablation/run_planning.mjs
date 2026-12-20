// Planning ablation harness (Experiment I). Uses the released graph and capability index;
// planning goes through graph_ablated.mjs (built by build_ablated.mjs) with the arguments
// stepsForGoal (server/utils/planner.js) passes in an empty study.
//
//   node run_planning.mjs goals                 derive goals.json (variables per goal, as in
//                                               manuscript/figures/v7/collect_graph.mjs)
//   node run_planning.mjs gate                  P0 must equal the released planGoal on every goal
//   node run_planning.mjs run [--configs P0,P1] [--reps 1] [--n 30] [--shard 0/4] [--out f]
//   node run_planning.mjs cases [--configs ...] controlled cases in cases/*.json
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { pathToFileURL, fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const mod = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadGraph, planGoal: releasedPlanGoal } = await mod('server/utils/graph.js');
const { capabilityIndex } = await mod('server/utils/capabilities.js');
const { readScope } = await mod('server/utils/planner.js');
const { uncovered, coverageFor } = await mod('server/utils/coverage.js');
const { getInfra } = await mod('server/utils/infra.js');
const A = await import(pathToFileURL(path.join(HERE, 'graph_ablated.mjs')).href);

export const CONFIGS = {
  P0: {},
  P1: { role: true },
  P2: { time: true },
  P3: { space: true },
  P4: { vars: true },
  P5: { coverage: true },
  P7: { role: true, time: true, space: true, vars: true, coverage: true },
};
// Same order as collect_graph.mjs.
const TRIES = [[], ['discharge'], ['precipitation'], ['sea_level'], ['air_temperature'], ['precipitation', 'pet'], ['discharge', 'precipitation'], ['nitrate', 'discharge'], ['ndwi']];

const argv = process.argv.slice(2);
const mode = argv[0];
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-abl-'));
const graph = loadGraph({ projectPath: scratch, refresh: true });
const { index } = await capabilityIndex({ projectPath: scratch });
const infraRaw = await getInfra();
const infra = { credentials: { earthdata: !!infraRaw.credentials?.nasa_earthdata, cds: !!infraRaw.credentials?.copernicus_cds } };
const emptyScope = await readScope(scratch);
fs.rmSync(scratch, { recursive: true, force: true });

// planner.js capabilityCost (not exported), verbatim.
function capabilityCost(entry) {
  const options = entry?.options || [];
  if (!options.length) return 20;
  const o = options.find((x) => x.availability !== 'unavailable');
  if (!o) return 10;
  if (o.kind === 'skill') return o.status === 'induced' && !o.validated ? 6 : o.validated ? 1 : 2;
  if (o.runtime === 'container') return o.availability === 'ready' ? 5 : 7 + Math.min(3, o.sizeGB ?? 3);
  return o.availability === 'ready' ? 3 : 4;
}
const costOf = (id) => capabilityCost(index[id]);

// Objective weights (sweep mode): the capability class of planner.js capabilityCost, priced by W.cap.
// Containers keep their released price (no weight class of their own).
const classOf = (entry) => {
  const opts = entry?.options || [];
  if (!opts.length) return 'hole';
  const o = opts.find((x) => x.availability !== 'unavailable');
  if (!o) return 'unavailable';
  if (o.runtime === 'container') return 'container';
  if (o.kind === 'skill') return o.status === 'induced' && !o.validated ? 'induced' : o.validated ? 'validated' : 'unvalidated';
  return o.availability === 'ready' ? 'ready' : 'install';
};
const weightedCost = (W) => (id) => { const k = classOf(index[id]); return k === 'container' || !W.cap ? capabilityCost(index[id]) : W.cap[k]; };

const commit = (() => { try { return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { return null; } })();
const dirty = (() => { try { return execSync('git status --porcelain -- compute/graph server/utils', { cwd: ROOT }).toString().trim().length > 0; } catch { return null; } })();
const META = { commit, graphOrPlannerModified: dirty, plannerSha: A.SOURCE_SHA, capabilities: Object.keys(graph.capabilities).length, datasets: Object.keys(graph.datasets).length, infra: infra.credentials, node: process.version, host: os.cpus()[0]?.model };

/**
 * One planning call as stepsForGoal makes it: data outside the study's area or period
 * is avoided (P5 removes that filter; stepsForGoal's retry with all data, when only
 * uncovered data reaches the goal, is kept).
 */
function planOnce(planFn, goal, { scope = emptyScope, registered = [], avoid = [], flags = {}, cost = costOf } = {}) {
  const args = (away) => ({
    graph, capability: goal.capability, type: goal.type, variables: goal.variables || [], space: goal.space,
    params: goal.params || {}, prefer: [], avoid: away, explore: false, costOf: cost, registered, infra, diagnostics: true,
  });
  const gaps = flags.coverage ? [] : uncovered(Object.values(graph.datasets), scope, graph.aliases).map((g) => g.id);
  for (const c of Object.values(graph.capabilities)) {
    const served = Object.values(graph.datasets).filter((d) => d.fetch === c.id);
    if (!flags.coverage && served.length && served.every((d) => gaps.includes(d.id))) gaps.push(c.id);
  }
  let r = planFn(args([...avoid, ...gaps]));
  let stats = { ...A.STATS, datasetPorts: { ...A.STATS.datasetPorts } };
  let usedUncovered = false;
  if (gaps.length) {
    const worse = (a, b) => (!a.steps.length ? b.steps.length > 0 : a.unresolved.length > b.unresolved.length);
    const all = planFn(args(avoid));
    const allStats = { ...A.STATS, datasetPorts: { ...A.STATS.datasetPorts } };
    stats.expansions += allStats.expansions;
    if (worse(r, all)) { r = all; stats = { ...allStats, expansions: stats.expansions }; usedUncovered = true; }
  }
  return { r, stats, usedUncovered };
}

const ablated = (flags) => (args) => { A.setAblation(flags); return A.planGoal(args); };

function record(config, goal, rep, out, ms) {
  const { r, stats, usedUncovered } = out;
  const ok = r.steps.length > 0 && !r.unresolved?.length;
  const steps = r.steps.map((s) => ({ id: s.id, capability: s.capability, params: s.params, dependsOn: s.dependsOn, dataset: s.dataset, port: s.dataset ? stats.datasetPorts[s.id] : undefined, diagnostic: !!s.diagnostic, produces: s.produces }));
  return {
    config, id: goal.id, case: goal.case, rep, ms: Math.round(ms * 10) / 10, ok, unresolved: r.unresolved,
    nSteps: r.steps.filter((s) => !s.diagnostic).length, nChecks: r.steps.filter((s) => s.diagnostic).length,
    expansions: stats.expansions, capped: stats.capped, cost: Number.isFinite(r.cost) ? r.cost : null, usedUncovered,
    variables: goal.variables || [], steps,
  };
}

const goalsFile = path.join(HERE, 'goals.json');
const loadGoals = () => JSON.parse(fs.readFileSync(goalsFile, 'utf8')).goals;

if (mode === 'goals') {
  // The first variable list that plans each capability with the released planner (collect_graph.mjs rule).
  const goals = [];
  for (const id of Object.keys(graph.capabilities)) {
    let pick = { id, capability: id, variables: [], domain: graph.capabilities[id].domain, plannedP0: false };
    for (const variables of TRIES) {
      const { r } = planOnce(releasedPlanGoal, { capability: id, variables });
      if (r.steps.length && !r.unresolved?.length) { pick = { ...pick, variables, plannedP0: true }; break; }
    }
    goals.push(pick);
  }
  fs.writeFileSync(goalsFile, JSON.stringify({ meta: META, goals }, null, 1));
  console.log(`goals: ${goals.length}; planned by the released planner: ${goals.filter((g) => g.plannedP0).length}`);
} else if (mode === 'gate') {
  const goals = loadGoals();
  const diffs = [];
  for (const g of goals) {
    const a = JSON.stringify(planOnce(releasedPlanGoal, g).r);
    const b = JSON.stringify(planOnce(ablated({}), g).r);
    if (a !== b) diffs.push(g.id);
  }
  const res = { meta: META, goals: goals.length, identical: goals.length - diffs.length, diffs };
  fs.writeFileSync(path.join(HERE, 'results', 'gate.json'), JSON.stringify(res, null, 1));
  console.log(`gate: ${res.identical}/${res.goals} identical${diffs.length ? `; differ: ${diffs.slice(0, 10).join(', ')}` : ''}`);
  process.exit(diffs.length ? 1 : 0);
} else if (mode === 'run') {
  const configs = opt('configs', Object.keys(CONFIGS).join(',')).split(',');
  const reps = Number(opt('reps', 1));
  const [k, n] = opt('shard', '0/1').split('/').map(Number);
  let goals = loadGoals().slice(0, Number(opt('n', 1e9)));
  if (opt('only')) goals = goals.filter((g) => opt('only').split(',').includes(g.id));
  goals = goals.filter((_, i) => i % n === k);
  const out = opt('out', path.join(HERE, 'results', `graphwide_${k}of${n}.jsonl`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ meta: { ...META, configs, reps, shard: `${k}/${n}` } }) + '\n');
  // Warm-up (module JIT, caches) before timing.
  planOnce(ablated({}), goals[0]);
  const t0 = performance.now();
  for (const g of goals) {
    for (const c of configs) {
      for (let rep = 0; rep < reps; rep++) {
        const t = performance.now();
        const res = planOnce(ablated(CONFIGS[c]), g, { flags: CONFIGS[c] });
        fs.appendFileSync(out, JSON.stringify(record(c, g, rep, res, performance.now() - t)) + '\n');
      }
    }
  }
  console.log(`run: ${goals.length} goals x ${configs.length} configs x ${reps} reps in ${((performance.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(ROOT, out)}`);
} else if (mode === 'cases') {
  const configs = opt('configs', Object.keys(CONFIGS).join(',')).split(',');
  const dir = path.join(HERE, opt('dir', 'cases'));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const out = opt('out', path.join(HERE, 'results', 'cases.jsonl'));
  fs.writeFileSync(out, JSON.stringify({ meta: { ...META, configs } }) + '\n');
  let n = 0;
  // Every catalog source: datasets, and capabilities without required inputs (fetchers, sources).
  const allSources = [...Object.keys(graph.datasets), ...Object.values(graph.capabilities)
    .filter((c) => !Object.values(c.in || {}).some((s) => !(s && typeof s === 'object' && s.optional))).map((c) => c.id)];
  for (const f of files) {
    for (const cs of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).cases) {
      const scope = { ...emptyScope, ...(cs.scope || {}), period: { start: null, end: null, ...(cs.scope?.period || {}) } };
      if (cs.scope?.bbox && cs.scope.lat == null) { scope.lat = (cs.scope.bbox.south + cs.scope.bbox.north) / 2; scope.lon = (cs.scope.bbox.west + cs.scope.bbox.east) / 2; }
      const avoid = [...(cs.avoid || []), ...(cs.avoidAllSources ? allSources : []), ...(cs.onlySources ? allSources.filter((id) => !cs.onlySources.includes(id) && !Object.values(graph.datasets).some((d) => cs.onlySources.includes(d.id) && d.fetch === id)) : [])];
      for (const c of configs) {
        const t = performance.now();
        const res = planOnce(ablated(CONFIGS[c]), { ...cs.goal, id: cs.id, case: cs.id }, { scope, registered: cs.registered || [], avoid, flags: CONFIGS[c] });
        const rec = record(c, { ...cs.goal, id: cs.id, case: cs.id }, 0, res, performance.now() - t);
        rec.coverage = Object.fromEntries(rec.steps.filter((s) => s.dataset).map((s) => [s.dataset, coverageFor(graph.datasets[s.dataset] || {}, scope, graph.aliases)]));
        fs.appendFileSync(out, JSON.stringify(rec) + '\n');
        n++;
      }
    }
  }
  console.log(`cases: ${n} plans -> ${path.relative(ROOT, out)}`);
} else if (mode === 'sweep') {
  // Objective-weight sensitivity: the complete planner (P0) under each weight file in weights/.
  const wdir = path.join(HERE, 'weights');
  const names = (opt('weights') ? opt('weights').split(',') : fs.readdirSync(wdir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''))).sort();
  const [k, n] = opt('shard', '0/1').split('/').map(Number);
  const goals = loadGoals().filter((_, i) => i % n === k);
  const outDir = opt('out', path.join(HERE, 'results', 'sweep'));
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of names) {
    const W = JSON.parse(fs.readFileSync(path.join(wdir, `${name}.json`), 'utf8'));
    const out = path.join(outDir, `${name}_${k}of${n}.jsonl`);
    fs.writeFileSync(out, JSON.stringify({ meta: { ...META, weights: name, W, shard: `${k}/${n}` } }) + '\n');
    A.setWeights(W);
    for (const g of goals) {
      const t = performance.now();
      const res = planOnce(ablated({}), g, { cost: weightedCost(W) });
      const rec = record('P0', g, 0, res, performance.now() - t);
      rec.weights = name;
      rec.classes = rec.steps.filter((s) => !s.diagnostic && !s.dataset).map((s) => classOf(index[s.capability]));
      fs.appendFileSync(out, JSON.stringify(rec) + '\n');
    }
  }
  A.setWeights({});
  console.log(`sweep: ${names.length} weight settings x ${goals.length} goals -> ${path.relative(ROOT, outDir)}`);
} else {
  console.log('usage: node run_planning.mjs goals | gate | run [...] | cases [...]');
}
process.exit(0);
