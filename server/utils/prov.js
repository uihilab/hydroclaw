/**
 * server/utils/prov.js
 * ────────────────────
 * The project's provenance graph in W3C PROV terms (compute/graph/README.md
 * §8), built from the run records in <project>/.hydroclaw/runs:
 *   entity   – a file, identified by path and content hash (one entity per
 *              distinct content, so a rewritten file is a new entity);
 *   activity – one run (skill, capabilities, method, runtime, times, params);
 *   agent    – HydroClaw and the skill (as prov:Plan via qualified association).
 * Relations: used, wasGeneratedBy, wasAssociatedWith, wasDerivedFrom.
 * lineage(file) walks back from an output to the inputs and runs behind it.
 */
import { promises as fs } from 'fs';
import path from 'path';

async function readRuns(projectPath) {
  const dir = path.join(projectPath, '.hydroclaw', 'runs');
  const names = (await fs.readdir(dir).catch(() => [])).filter((n) => n.endsWith('.json')).sort();
  const runs = [];
  for (const n of names) {
    try {
      runs.push({ id: `run:${n.replace(/\.json$/, '')}`, file: n, ...JSON.parse(await fs.readFile(path.join(dir, n), 'utf8')) });
    } catch {}
  }
  return runs;
}

const norm = (p) => String(p).replace(/\\/g, '/');
const entityId = (p, hash) => `file:${norm(p)}#${String(hash).slice(0, 12)}`;

/** PROV-JSON document for the project. */
export async function buildProv(projectPath) {
  const runs = await readRuns(projectPath);
  const doc = {
    prefix: { hydroclaw: 'https://hydroclaw.org/ns#', file: 'file:', run: 'run:', skill: 'skill:' },
    entity: {}, activity: {}, agent: { 'hydroclaw:scaffold': { 'prov:type': 'prov:SoftwareAgent' } },
    used: {}, wasGeneratedBy: {}, wasAssociatedWith: {}, wasDerivedFrom: {},
  };
  let n = 0;
  const rel = (bag, value) => { doc[bag][`_:${bag}${++n}`] = value; };
  for (const r of runs) {
    doc.activity[r.id] = {
      'prov:startTime': r.startedAt, 'prov:endTime': r.finishedAt,
      'hydroclaw:skill': r.skill, 'hydroclaw:capabilities': r.capabilities, 'hydroclaw:method': r.method,
      'hydroclaw:runtime': `${r.runtime} ${r.runtimeVersion || ''}`.trim(), 'hydroclaw:exitCode': r.exitCode,
      'hydroclaw:status': r.skillStatus || r.skillScope || null, 'hydroclaw:record': `.hydroclaw/runs/${r.file}`,
      ...(r.run ? { 'hydroclaw:question': r.run.questionId || null, 'hydroclaw:pipeline': r.run.swarmId || null, 'hydroclaw:step': r.run.step || null } : {}),
    };
    const plan = `skill:${r.skill}@${r.skillVersion || 'unversioned'}`;
    doc.entity[plan] ??= { 'prov:type': 'prov:Plan', 'hydroclaw:entrypointSha256': r.entrypointSha256, 'hydroclaw:references': r.references };
    rel('wasAssociatedWith', { 'prov:activity': r.id, 'prov:agent': 'hydroclaw:scaffold', 'prov:plan': plan });
    const ins = Object.entries(r.inputs || {}).map(([p, h]) => entityId(p, h));
    const outs = Object.entries(r.outputs || {}).map(([p, h]) => entityId(p, h));
    for (const [p, h] of [...Object.entries(r.inputs || {}), ...Object.entries(r.outputs || {})]) {
      doc.entity[entityId(p, h)] ??= { 'prov:location': norm(p), 'hydroclaw:sha256': h };
    }
    for (const e of ins) rel('used', { 'prov:activity': r.id, 'prov:entity': e });
    for (const e of outs) {
      rel('wasGeneratedBy', { 'prov:entity': e, 'prov:activity': r.id, 'prov:time': r.finishedAt });
      for (const i of ins) rel('wasDerivedFrom', { 'prov:generatedEntity': e, 'prov:usedEntity': i, 'prov:activity': r.id });
    }
  }
  return doc;
}

/** Runs and source files behind one output (most recent version of that path). */
export async function lineage(projectPath, file) {
  const doc = await buildProv(projectPath);
  const target = norm(file);
  const gen = Object.values(doc.wasGeneratedBy);
  const usedBy = Object.values(doc.used);
  const start = gen.filter((g) => doc.entity[g['prov:entity']]?.['prov:location'] === target).pop();
  if (!start) return { file: target, runs: [], sources: [] };
  const runs = [];
  const sources = new Set();
  const seen = new Set();
  const walk = (entity) => {
    const g = gen.filter((x) => x['prov:entity'] === entity).pop();
    if (!g) { sources.add(doc.entity[entity]['prov:location']); return; }
    if (seen.has(g['prov:activity'])) return;
    seen.add(g['prov:activity']);
    const a = doc.activity[g['prov:activity']];
    runs.push({ run: g['prov:activity'], skill: a['hydroclaw:skill'], method: a['hydroclaw:method'], record: a['hydroclaw:record'] });
    for (const u of usedBy.filter((x) => x['prov:activity'] === g['prov:activity'])) walk(u['prov:entity']);
  };
  walk(start['prov:entity']);
  return { file: target, runs: runs.reverse(), sources: [...sources] };
}
