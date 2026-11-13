#!/usr/bin/env node
// Data for the HydroClaw animations: the method graph laid out by domain, the plan, runs and
// figures of the Gulf compound-flooding example, and the plan of the Beaver Dam flood example. Everything comes from the repository; nothing is
// invented. Output: out/data.json (+ the figures and logo copied next to it).
//   node build-data.mjs [hydroclaw root]
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.argv[2] || path.join(HERE, '..', '..');
const { loadGraph, describeCapability } = await import(pathToFileURL(path.join(ROOT, 'server/utils/graph.js')));
const { libraryEntries } = await import(pathToFileURL(path.join(ROOT, 'server/utils/methodLibrary.js')));
const OUT = path.join(HERE, 'out');
const STUDY = path.join(ROOT, 'examples', 'gulf-compound-flooding', 'codex-gpt-6.1-sol');
const FLOOD = path.join(ROOT, 'examples', 'beaverdam-flood-inundation', 'codex-gpt-6.1-sol');
fs.mkdirSync(OUT, { recursive: true });

const graph = loadGraph({});
const core = (x) => !x.layer || x.layer === 'core';
const caps = Object.values(graph.capabilities).filter(core);
const methods = Object.values(graph.methods).filter((m) => core(m) && graph.capabilities[m.capability]);
const datasets = Object.entries(graph.datasets).filter(([, d]) => core(d)).map(([id, d]) => ({ id, ...d }));
const lib = await libraryEntries();

// Layout (world units, origin at the centre): domains on an ellipse around the shared domain;
// families, capabilities as golden-angle spirals; methods and implementations around their parent;
// datasets on each domain's outer ring.
// Nine scientific domains every 40 degrees on an ellipse (x 1.1, y 0.72), starting at the top.
const DOMAINS = [
  ['glue', 'Shared methodology', 0, 0],
  ['hydroclimate', 'Hydroclimate', 0, -0.72],
  ['snow', 'Snow and ice', 0.707, -0.552],
  ['ocean_coastal', 'Ocean and coastal', 1.083, -0.125],
  ['flash_flood', 'Flash floods', 0.953, 0.36],
  ['water_quality', 'Water quality', 0.376, 0.677],
  ['urban', 'Urban hydrology', -0.376, 0.677],
  ['geospatial', 'Geospatial analysis', -0.953, 0.36],
  ['statistics', 'Statistical methods', -1.083, -0.125],
  ['hydrology', 'Hydrology', -0.707, -0.552],
];
const W = 1000, H = 600;
const GA = Math.PI * (3 - Math.sqrt(5));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const spiral = (cx, cy, i, step) => { const r = step * Math.sqrt(i + 0.6); const a = i * GA; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };

// capabilities first, de-overlapped; children placed afterwards around the final positions
const capPos = new Map();
const domainOut = [];
for (const [dom, label, ux, uy] of DOMAINS) {
  const cx = ux * W * 0.33, cy = uy * H * 0.42;
  const dcaps = caps.filter((c) => c.domain === dom);
  const fams = [...new Set(dcaps.map((c) => c.family))];
  const R = Math.sqrt(dcaps.length) * 14;
  fams.forEach((fam, fi) => {
    const [fx, fy] = fams.length === 1 ? [cx, cy] : spiral(cx, cy, fi, (R / Math.sqrt(fams.length)) * 1.1);
    dcaps.filter((c) => c.family === fam).forEach((c, ci) => capPos.set(c.id, spiral(fx, fy, ci, 10)));
  });
  domainOut.push({ id: dom, label, x: cx, y: cy, r: R + 16, caps: dcaps.length });
}
const ids = [...capPos.keys()];
for (let it = 0; it < 40; it++) for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
  const p = capPos.get(ids[a]), q = capPos.get(ids[b]);
  const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1;
  if (d < 14) { const s = (14 - d) / 2 / d; p[0] -= dx * s; p[1] -= dy * s; q[0] += dx * s; q[1] += dy * s; }
}
const nodes = [];
const idx = new Map();
const add = (n) => { idx.set(`${n.t}:${n.id}`, nodes.length); nodes.push(n); return nodes.length - 1; };
for (const c of caps) {
  const [x, y] = capPos.get(c.id);
  const ci = add({ t: 'c', id: c.id, label: c.label, d: c.domain, x, y });
  const ms = methods.filter((m) => m.capability === c.id);
  ms.forEach((m, mi) => {
    const a = (mi / ms.length) * Math.PI * 2 + rnd() * 0.8;
    const r = 5 + rnd() * 2;
    const mx = x + r * Math.cos(a), my = y + r * Math.sin(a);
    const mIdx = add({ t: 'm', id: m.id, label: m.label, d: c.domain, x: mx, y: my, p: ci });
    (m.implementations || []).slice(0, 2).forEach((im, ii) => {
      const b = a + (ii - 0.5) * 1.1;
      add({ t: 'i', id: `${m.id}#${ii}`, label: `${im.package || im.runtime}`, d: c.domain, x: mx + 3 * Math.cos(b), y: my + 3 * Math.sin(b), p: mIdx });
    });
  });
}
const dsDomain = (ds) => graph.capabilities[ds.fetch]?.domain || 'glue';
for (const D of domainOut) {
  const list = datasets.filter((ds) => dsDomain(ds) === D.id);
  list.forEach((ds, k) => {
    const a = (k / Math.max(1, list.length)) * Math.PI * 2 + 0.3;
    add({ t: 'ds', id: ds.id, label: ds.label, d: D.id, x: D.x + (D.r + 4) * Math.cos(a), y: D.y + (D.r + 4) * 0.8 * Math.sin(a), p: idx.get(`c:${ds.fetch}`) });
  });
}

// links between capabilities: one capability's output fills another's input
const links = [];
for (const c of caps) for (const to of describeCapability(graph, c.id)?.feedsAll || []) {
  if (idx.has(`c:${to}`)) links.push([idx.get(`c:${c.id}`), idx.get(`c:${to}`)]);
}

// The Gulf study: questions, plan steps, runs, figures
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
const SKILL_BY_CAP = {};
for (const dir of [STUDY, FLOOD]) {
  const rd = path.join(dir, '.hydroclaw', 'runs');
  for (const f of fs.readdirSync(rd)) { const r = readJson(rd, f); for (const c of r.capabilities || []) SKILL_BY_CAP[c] ??= r.skill; }
}
const stepOf = (s) => ({ id: s.id, cap: s.capability, label: graph.capabilities[s.capability]?.label || s.label, dependsOn: s.dependsOn || [],
  method: (s.params?.method_id || '').split('@')[0] || null,
  // the runtime the step's method ran in (method_id is method@runtime:package)
  runtime: ((s.params?.method_id || '').split('@')[1] || '').split(':')[0] || null,
  method_pkg: ((s.params?.method_id || '').split('@')[1] || '').split(':')[1] || null,
  // steps without a library method ran through a skill; its name comes from the run records
  skill: SKILL_BY_CAP[s.capability] || null,
  node: idx.get(`c:${s.capability}`) ?? null });
const questions = readJson(STUDY, '.hydroclaw', 'questions.json').questions;
const plans = questions.map((q) => {
  const p = readJson(STUDY, '.hydroclaw', 'questions', q.id, 'plan.json');
  return { id: q.id, text: q.text, title: p.title, startedAt: p.runs?.[0]?.startedAt || null, steps: p.steps.map(stepOf) };
});
const floodQ = readJson(FLOOD, '.hydroclaw', 'questions.json').questions[0];
const flood = {
  title: 'Flood mapping with FluxCell', question: floodQ.text,
  sub: 'Beaverdam Creek, Virginia, 16 May 2014: 2-D shallow water on the GPU, baseline and two roughness cases',
  steps: readJson(FLOOD, '.hydroclaw', 'questions', 'q1', 'plan.json').steps.map(stepOf),
};
const runDir = path.join(STUDY, '.hydroclaw', 'runs');
const runs = fs.readdirSync(runDir).filter((f) => f.endsWith('.json')).sort().map((f) => {
  const r = JSON.parse(fs.readFileSync(path.join(runDir, f), 'utf8'));
  return { skill: r.skill, caps: r.capabilities || [], start: r.startedAt, end: r.finishedAt, ok: r.exitCode === 0 };
});
const countDir = (d) => (fs.existsSync(d) ? fs.readdirSync(d).length : 0);
const decisions = fs.readFileSync(path.join(STUDY, '.hydroclaw', 'decisions.jsonl'), 'utf8').split('\n').filter(Boolean).length;
const FIGS = [['q3/surge_comparison/surge_return_levels.png', 'Storm-surge return levels, three bays'],
  ['q3/timing_comparison/monthly_exceedance_fractions.png', 'Monthly exceedances of the surge threshold'],
  ['q3/dependence_comparison/annual_joint_return_periods.png', 'Joint surge and river-flow return periods'],
  ['q3/event_comparison/largest_named_events.png', 'Largest named storms behind the extremes']];
const figures = FIGS.map(([rel, title], i) => {
  const name = `fig${i + 1}.png`;
  fs.copyFileSync(path.join(STUDY, 'Analysis', rel), path.join(OUT, name));
  return { file: name, title };
});
fs.copyFileSync(path.join(ROOT, 'docs', 'images', 'hydroclaw-logo.svg'), path.join(OUT, 'logo.svg'));

const totals = {
  capabilities: caps.length, methods: methods.length,
  implementations: methods.reduce((s, m) => s + (m.implementations || []).length, 0),
  datasets: datasets.length, links: links.length,
  references: Object.keys(graph.references || {}).length,
  validated: methods.filter((m) => (m.validation || []).length).length,
  runtimes: methods.reduce((o, m) => { for (const i of m.implementations || []) o[i.runtime] = (o[i.runtime] || 0) + 1; return o; }, {}),
};
const data = {
  totals, domains: domainOut,
  nodes: nodes.map(({ t, x, y, d, p, label, id }) => ({ t, x: +x.toFixed(1), y: +y.toFixed(1), d, p, id, label })),
  links, plans, flood, runs, scripts: countDir(path.join(STUDY, '.hydroclaw', 'scripts')), decisions, figures,
  study: { title: 'Compound flooding at three Gulf estuaries' },
};
fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(data));
console.log(JSON.stringify({ totals, nodes: nodes.length, plans: [...plans, { id: 'flood', ...flood }].map((p) => [p.id, p.steps.length, p.steps.filter((s) => s.node == null).map((s) => s.cap)]), runs: runs.length, ok: runs.filter((r) => r.ok).length, scripts: data.scripts, decisions }));
