import fs from 'fs/promises';
import path from 'path';
import { loadGraph, lintGraph, checkContribution, invalidateGraphs, USER_GRAPH_DIR } from './graph.js';

// Proposed capabilities live in the project layer of the method graph
// (<project>/.hydroclaw/graph/domains/<domain>.json) or, for every study on
// this instance, the user layer (~/.hydroclaw/graph/domains/<domain>.json),
// where the planner can use them at once. A proposal is written only when the
// graph lint and the contribution rules pass; CONTRIBUTING.md takes it to the
// shared graph.

const SECTIONS = { families: 'family', variables: 'variable', capabilities: 'capability', methods: 'method', datasets: 'dataset', references: 'reference' };

export async function proposeCapability(projectPath, { domain, label, layer = 'project', dryRun = false, ...proposal }) {
  if (!['project', 'user'].includes(layer)) return { ok: false, error: "layer is 'project' (this study) or 'user' (every study on this instance)" };
  if (layer === 'project' && !projectPath) return { ok: false, error: 'projectPath is required for the project layer' };
  if (!/^[a-z][a-z0-9_]*$/.test(domain || '')) return { ok: false, error: 'domain must be lower case with underscores, e.g. ocean_coastal' };
  if (!Object.keys(proposal.capabilities || {}).length) return { ok: false, error: 'capabilities: give at least one {id: {label, family, in, out}}' };

  // Ids already in an earlier layer would be ignored (earlier layers win);
  // ids in the target layer itself are updated.
  const shared = loadGraph({ refresh: true });
  const clashes = Object.entries(SECTIONS).filter(([k]) => k !== 'families')
    .flatMap(([k, name]) => Object.keys(proposal[k] || {}).filter((id) => shared[k][id] && shared[k][id].layer !== layer).map((id) => `${name} '${id}'`));
  if (clashes.length) {
    return { ok: false, error: `Already in the shared graph: ${clashes.join(', ')}. Use new ids, or propose changes to existing entries by pull request (CONTRIBUTING.md).` };
  }

  const base = layer === 'user' ? USER_GRAPH_DIR : path.join(projectPath, '.hydroclaw', 'graph');
  const file = path.join(base, 'domains', `${domain}.json`);
  const graphOf = () => {
    invalidateGraphs();
    return loadGraph({ projectPath: layer === 'project' ? projectPath : undefined, refresh: true });
  };
  const before = await fs.readFile(file, 'utf8').catch(() => null);
  const doc = before ? JSON.parse(before) : { domain, label: label || shared.domains[domain]?.label || domain };
  for (const k of Object.keys(SECTIONS)) if (proposal[k]) doc[k] = { ...(doc[k] || {}), ...proposal[k] };
  // Marked until the shared graph accepts them.
  for (const k of ['capabilities', 'methods']) for (const id of Object.keys(proposal[k] || {})) doc[k][id] = { ...doc[k][id], status: 'proposed' };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);

  const graph = graphOf();
  const ids = { capabilities: Object.keys(proposal.capabilities), methods: Object.keys(proposal.methods || {}), variables: Object.keys(proposal.variables || {}) };
  const all = new Set(Object.values(ids).flat());
  // Lint findings that concern this proposal ("capability <id> in.x", or the file itself).
  const mine = (e) => e.file === file || all.has(String(e.where || '').split(' ')[1]);
  const lint = lintGraph(graph, { domain });
  const rules = checkContribution(graph, ids);
  const errors = [...lint.errors.filter(mine), ...rules.errors];
  const warnings = [...lint.warnings.filter(mine), ...rules.warnings];

  const keep = !dryRun && !errors.length;
  if (!keep) {
    if (before == null) await fs.rm(file, { force: true });
    else await fs.writeFile(file, before);
    graphOf();
  }
  return {
    ok: !errors.length,
    written: keep ? file : null,
    errors,
    warnings,
    next: errors.length ? 'Fix the errors and propose again.'
      : `${keep ? `The planner can use it ${layer === 'user' ? 'in every study on this instance' : 'in this study'} now.` : 'Checks pass (dry run, nothing written).'} To share it: copy these entries into compute/graph/domains/${domain}.json without "status", run node scripts/check-graph.mjs --since origin/main, and open a pull request (CONTRIBUTING.md).`,
  };
}
