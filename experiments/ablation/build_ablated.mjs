// Builds graph_ablated.mjs from server/utils/graph.js: the signature, matching and
// planning sections copied verbatim, with each reasoning mechanism wrapped in a flag.
// Every patch must match the source exactly once, so a change to graph.js that moves
// a mechanism fails the build instead of silently leaving it on.
//   node experiments/ablation/build_ablated.mjs
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', '..', 'server', 'utils', 'graph.js');
const raw = fs.readFileSync(SRC, 'utf8');
const src = raw.replace(/\r\n/g, '\n');
const sha = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);

const between = (start, end) => {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + 1);
  if (a < 0 || b < 0) throw new Error(`section not found: ${start}`);
  return src.slice(a, b);
};
const constLine = (name) => {
  const m = src.match(new RegExp(`^const ${name} = .*;$`, 'm'));
  if (!m) throw new Error(`constant not found: ${name}`);
  return m[0];
};

let body = [
  constLine('MAX_DEPTH'),
  constLine('MAX_EXPANSIONS'),
  constLine('TIME_ORDER'),
  '',
  between('// ── Signatures', '// ── Connectivity'),
  between('// A concrete available type `t` satisfies an input port', '// ── Browsing links'),
].join('\n');

// [mechanism, target, replacement]
const PATCHES = [
  // P2/P3: temporal resolution and spatial support in goal ↔ producer matching. P1: role.
  ['time,space,role', "  if (!part(goal.kind, port.kind) || !part(goal.time, port.time) || !part(goal.space, port.space)) return null;\n  if (goal.role != null && goal.role !== '*') {",
    "  if (!part(goal.kind, port.kind) || (!ABL.time && !part(goal.time, port.time)) || (!ABL.space && !part(goal.space, port.space))) return null;\n  if (!ABL.role && goal.role != null && goal.role !== '*') {"],
  // P4: the goal's variables must be provided by the producer.
  ['vars', "  const want = goal.vars.filter((v) => !isVar(v) && v !== '*');",
    "  const want = ABL.vars ? [] : goal.vars.filter((v) => !isVar(v) && v !== '*');"],
  // P1: model output only when asked for by role; masks carry no values.
  ['role', '  const asData = (goal, t) => goal.role != null || !MODELLED.has(t?.role);',
    '  const asData = (goal, t) => ABL.role || goal.role != null || !MODELLED.has(t?.role);'],
  ['role', "  const isMask = (goal, t) => goal.role == null && t?.role === 'mask';",
    "  const isMask = (goal, t) => !ABL.role && goal.role == null && t?.role === 'mask';"],
  // P1: roles preserved through pass-through transforms.
  ['role', "        if (t && t.role == null && goal.role && goal.role !== '*' && passesThrough(cap, t)) {",
    "        if (!ABL.role && t && t.role == null && goal.role && goal.role !== '*' && passesThrough(cap, t)) {"],
  ['role', "      if (p.type.role == null && (bnd.inherit || againstModel) && p.type.vars.some(isVar)) sub.role = bnd.inherit || 'observed';",
    "      if (!ABL.role && p.type.role == null && (bnd.inherit || againstModel) && p.type.vars.some(isVar)) sub.role = bnd.inherit || 'observed';"],
  // P2: time parameters bound through types must be accepted values; no disaggregation.
  ['time', '      if (allowed && !isOpen(v) && !allowed.includes(v)) return null;',
    '      if (!ABL.time && allowed && !isOpen(v) && !allowed.includes(v)) return null;'],
  ['time', '        if (targetTime && got && isOpen(p.type.time) && tooCoarse(got.time)) continue;',
    '        if (!ABL.time && targetTime && got && isOpen(p.type.time) && tooCoarse(got.time)) continue;'],
  // P4: the goal's variables propagate to upstream methods; every placeholder must be bound.
  ['vars', '    if (depth > 0 && rootVars.length) {',
    '    if (!ABL.vars && depth > 0 && rootVars.length) {'],
  ['vars', '      if (p.type.vars.length && p.type.vars.every(isVar) && p.type.vars.some((v) => !(Array.isArray(b.vars[v]) && b.vars[v].length))) return null;',
    '      if (!ABL.vars && p.type.vars.length && p.type.vars.every(isVar) && p.type.vars.some((v) => !(Array.isArray(b.vars[v]) && b.vars[v].length))) return null;'],
  // Reverse matching (what a chosen producer delivers binds the capability's open parts).
  ['time,space,role,vars', "  if (!part(t.kind, p.kind) || !part(t.time, p.time) || !part(t.space, p.space)) return null;\n  if (p.role != null && p.role !== '*' && !part(t.role ?? 'observed', p.role)) return null;\n  const literal = p.vars.filter((v) => !isVar(v));\n  if (literal.some((v) => !t.vars.includes(v))) return null;\n  const tv = p.vars.find(isVar);\n  if (tv) {",
    "  if (!part(t.kind, p.kind) || (!ABL.time && !part(t.time, p.time)) || (!ABL.space && !part(t.space, p.space))) return null;\n  if (!ABL.role && p.role != null && p.role !== '*' && !part(t.role ?? 'observed', p.role)) return null;\n  const literal = p.vars.filter((v) => !isVar(v));\n  if (!ABL.vars && literal.some((v) => !t.vars.includes(v))) return null;\n  const tv = ABL.vars ? null : p.vars.find(isVar);\n  if (tv) {"],
  // Instrumentation only (no change in behaviour): search complexity and dataset ports.
  ['stats', '    if (depth > MAX_DEPTH || ++expansions > MAX_EXPANSIONS) return null;',
    '    if (depth > MAX_DEPTH) return null;\n    STATS.expansions++;\n    if (++expansions > MAX_EXPANSIONS) { STATS.capped = true; return null; }'],
  ['stats', "      steps.push({ id, capability: ds.fetch || 'fetch', params: p, dependsOn: [], purpose: `${ds.label} (${ds.provider})`, dataset: ds.id, cost: node.cost, routes: routesOf(node) });",
    "      STATS.datasetPorts[id] = node.port;\n      steps.push({ id, capability: ds.fetch || 'fetch', params: p, dependsOn: [], purpose: `${ds.label} (${ds.provider})`, dataset: ds.id, cost: node.cost, routes: routesOf(node) });"],
  ['stats', '  const A = graph.aliases;\n  const caps = Object.values(graph.capabilities).filter((c) => !isWildcardSource(c, A) && !avoid.includes(c.id));',
    '  STATS.expansions = 0; STATS.capped = false; STATS.datasetPorts = {};\n  const A = graph.aliases;\n  const caps = Object.values(graph.capabilities).filter((c) => !isWildcardSource(c, A) && !avoid.includes(c.id));'],
  // P6 / objective sensitivity: dataset and time-step weights read from WEIGHTS when set
  // (capability weights come in through costOf). Unset, the released constants apply.
  ['weights', 'const DATASET_COST = { registered: 0, open: 0.5, credential: 4, unavailable: 50 };',
    'const DATASET_COST_BASE = { registered: 0, open: 0.5, credential: 4, unavailable: 50 };\nconst DATASET_COST = new Proxy({}, { get: (_, k) => (WEIGHTS.dataset || DATASET_COST_BASE)[k] });'],
  ['weights', 'const TIME_COST = { instant: 0.4, subdaily: 0.35, hourly: 0.3, daily: 0.2, monthly: 0.1, seasonal: 0.05, annual: 0.05, static: 0, event: 0.1 };',
    'const TIME_COST_BASE = { instant: 0.4, subdaily: 0.35, hourly: 0.3, daily: 0.2, monthly: 0.1, seasonal: 0.05, annual: 0.05, static: 0, event: 0.1 };\nconst TIME_COST = new Proxy({}, { get: (_, k) => (WEIGHTS.time || TIME_COST_BASE)[k] });'],
];

for (const [what, from, to] of PATCHES) {
  const n = body.split(from).length - 1;
  if (n !== 1) throw new Error(`patch (${what}) matched ${n} times:\n${from}`);
  body = body.replace(from, () => to);
}

const header = `// GENERATED by build_ablated.mjs from server/utils/graph.js (sha256 ${sha}). Do not edit.
// Matching and planning copied verbatim; each reasoning mechanism is behind a flag in ABL.
// With every flag false the planner is the released one (checked by run_planning.mjs --gate).
export const SOURCE_SHA = '${sha}';
export const ABL = { role: false, time: false, space: false, vars: false };
export function setAblation(flags = {}) { for (const k of Object.keys(ABL)) ABL[k] = !!flags[k]; }
export const STATS = { expansions: 0, capped: false, datasetPorts: {} };
export const WEIGHTS = {};
export function setWeights(w = {}) { for (const k of Object.keys(WEIGHTS)) delete WEIGHTS[k]; Object.assign(WEIGHTS, w); }

`;
fs.writeFileSync(path.join(HERE, 'graph_ablated.mjs'), header + body);
console.log(`graph_ablated.mjs written from graph.js ${sha}; ${PATCHES.length} patches applied`);
