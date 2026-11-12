import type { GraphEdge, GraphNode } from './LayeredGraph';

// One capability of the method graph as GET /api/hydro-plan/graph?capability=
// returns it, and its neighbourhood drawn one step each way: datasets and
// capabilities that feed it, the checks of its assumptions, and its uses.
// Shared by the method graph browser and a plan step's provenance.

export type Citation = { id: string; cite: string | null; url: string | null };
export type CapabilityMethod = {
  id: string; label: string; procedure?: string; references: string[]; citations?: Citation[];
  /** When to choose it over the capability's other methods. */
  when?: string | null;
  implementations: string[]; validation: string[];
};
export type CapabilityDetail = {
  id: string; label: string; domain: string; family: string; layer?: string; status?: string | null;
  in: Record<string, string>; out: Record<string, string>; params: Record<string, unknown>;
  assumptions: { id: string; label?: string | null; tests: string[] }[]; methods: CapabilityMethod[]; feeds: string[];
  /** How to use it: choosing a method, checks, what to report, pitfalls, methods not in the graph yet. */
  guidance?: { choose?: string; checks?: string[]; report?: string[]; pitfalls?: string[]; gaps?: string[] } | null;
  /** Analyses that take any series, listed apart from the specific uses. */
  feedsGeneric: string[];
  /** generic: input signatures open on every variable (any series fills them). */
  fedBy: { capabilities: string[]; transforms: string[]; datasets: string[]; generic: string[]; bridged: string[] };
  /** Labels of the capabilities named above. */
  labels?: Record<string, string>;
};

export const NEIGHBOURHOOD_COLUMNS = { 0: 'Data', 1: 'Inputs from', 2: 'Capability', 3: 'Checks and uses' };
const KIND_NAME: Record<string, string> = { series: 'series', grid: 'grid', table: 'table', profile: 'profile', events: 'event set', geometry: 'geometry', model: 'model' };

export function neighbourhood(detail: CapabilityDetail, label: (id: string) => string) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const { fedBy } = detail;
  const up = [...fedBy.capabilities.slice(0, 4), ...fedBy.transforms.slice(0, 2)];
  for (const d of fedBy.datasets.slice(0, 5)) {
    nodes.push({ id: `ds:${d}`, label: d, kind: 'data', column: 0 });
    edges.push({ from: `ds:${d}`, to: detail.id });
  }
  // Datasets holding the variables in another form, reached through a shared transform.
  for (const d of fedBy.bridged.slice(0, Math.max(0, 5 - fedBy.datasets.length))) {
    nodes.push({ id: `ds:${d}`, label: d, sub: 'via a shared transform', tag: 'Dataset, transformed', kind: 'data', column: 0 });
    edges.push({ from: `ds:${d}`, to: detail.id, dashed: true });
  }
  for (const c of up) {
    const glue = fedBy.transforms.includes(c);
    nodes.push({ id: c, label: label(c), sub: c, kind: glue ? 'transform' : 'method', column: 1 });
    edges.push({ from: c, to: detail.id, dashed: glue });
  }
  // A port open on every variable takes any series: one node, not every producer.
  fedBy.generic.forEach((sig, i) => {
    const kind = KIND_NAME[sig.split('<')[0]] || 'data';
    nodes.push({ id: `any:${i}`, label: `Any ${kind}`, sub: sig, tag: 'Generic input', kind: 'transform', column: 1,
      title: `Any ${kind} fills this input (${sig}); the variable is chosen by the goal.` });
    edges.push({ from: `any:${i}`, to: detail.id, dashed: true });
  });
  const hasInputs = Object.keys(detail.in).length > 0;
  // Transforms only reshape a series that already exists, so they are not a source.
  if (hasInputs && !fedBy.capabilities.length && !fedBy.datasets.length && !fedBy.bridged.length && !fedBy.generic.length) {
    nodes.push({ id: 'none:in', label: 'No source in the catalog', sub: Object.values(detail.in)[0], kind: 'hole', column: 0,
      title: 'No dataset or capability in the graph produces this input, so the planner cannot reach this capability from data.' });
    edges.push({ from: 'none:in', to: detail.id, dashed: true });
  }
  const impl = detail.methods.some((m) => m.implementations.length);
  nodes.push({ id: detail.id, label: detail.label, sub: `${detail.methods.length} method${detail.methods.length === 1 ? '' : 's'}`, kind: impl ? 'focus' : 'hole', column: 2 });
  for (const a of detail.assumptions.slice(0, 3)) {
    for (const t of a.tests.slice(0, 1)) {
      const id = `chk:${a.id}:${t}`;
      nodes.push({ id, label: label(t), sub: `checks ${a.id.replace(/_/g, ' ')}`, kind: 'check', column: 3 });
      edges.push({ from: detail.id, to: id, dashed: true });
    }
  }
  for (const c of detail.feeds.slice(0, 5)) {
    nodes.push({ id: c, label: label(c), sub: c, kind: 'output', column: 3 });
    edges.push({ from: detail.id, to: c });
  }
  if (detail.feedsGeneric.length) {
    nodes.push({ id: 'any:out', label: `${detail.feedsGeneric.length} generic analyses`, sub: 'take any series', tag: 'Generic use', kind: 'transform', column: 3,
      title: detail.feedsGeneric.map(label).join('\n') });
    edges.push({ from: detail.id, to: 'any:out', dashed: true });
  }
  return { nodes, edges };
}
