import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api.js';
import LayeredGraph, { GraphLegend, type GraphEdge, type GraphNode } from './LayeredGraph';
import { neighbourhood, NEIGHBOURHOOD_COLUMNS, type CapabilityDetail as Detail } from './neighbourhood';

// Browser for the method graph (compute/graph): domains → capabilities, and for
// one capability its neighbourhood (datasets and steps that feed it, steps it
// feeds), typed ports, assumptions with their tests, and methods with their
// implementations, references and validation sources.

type CapRow = { id: string; label: string; family: string; familyLabel: string; layer?: string; status?: string | null; methods: number; implementations: number; holes: number; validated: number };
type Domain = { id: string; label: string; capabilities: CapRow[] };
type Index = { totals: Record<string, number>; domains: Domain[] };

// Capabilities added outside the shared graph: on this instance (user layer) or in the chosen study.
const LAYER: Record<string, string> = { user: 'this instance', project: 'this study' };

const DOMAIN_ORDER = ['hydrology', 'hydroclimate', 'ocean_coastal', 'water_quality', 'geospatial', 'statistics', 'glue'];
const TOTALS: [string, string][] = [['capabilities', 'capabilities'], ['methods', 'methods'], ['implementations', 'implementations'], ['packages', 'packages'], ['datasets', 'datasets'], ['references', 'references']];

const get = async <T,>(url: string): Promise<T> => {
  const r = await authenticatedFetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

export default function MethodGraphView({ focus, projectPath }: { focus?: string; projectPath?: string } = {}) {
  const [index, setIndex] = useState<Index | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ hydrology: true });
  const [selected, setSelected] = useState(focus || 'frequency.flood.annual');
  // Below 768 px the list and the chosen capability take turns on screen.
  const [showDetail, setShowDetail] = useState(!!focus);
  useEffect(() => { if (focus) { setSelected(focus); setShowDetail(true); } }, [focus]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const scope = projectPath ? `&projectPath=${encodeURIComponent(projectPath)}` : '';
  useEffect(() => {
    get<Index>(`/api/hydro-plan/graph?index=1${scope}`).then(setIndex).catch((e) => setError(e.message));
  }, [scope]);

  useEffect(() => {
    if (!selected) return;
    setLoadingDetail(true);
    get<Detail>(`/api/hydro-plan/graph?capability=${encodeURIComponent(selected)}${scope}`)
      .then(setDetail).catch(() => setDetail(null)).finally(() => setLoadingDetail(false));
  }, [selected, scope]);

  const labels = useMemo(() => new Map((index?.domains || []).flatMap((d) => d.capabilities.map((c) => [c.id, c.label] as const))), [index]);
  const domains = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...(index?.domains || [])]
      .sort((a, b) => DOMAIN_ORDER.indexOf(a.id) - DOMAIN_ORDER.indexOf(b.id))
      .map((d) => ({ ...d, capabilities: q ? d.capabilities.filter((c) => `${c.id} ${c.label} ${c.familyLabel}`.toLowerCase().includes(q)) : d.capabilities }))
      .filter((d) => d.capabilities.length);
  }, [index, query]);

  const graph = useMemo(() => (detail
    ? neighbourhood(detail, (c) => labels.get(c) || c)
    : { nodes: [] as GraphNode[], edges: [] as GraphEdge[] }), [detail, labels]);

  if (error) return <div className="p-6 text-sm text-destructive">Could not load the method graph: {error}</div>;
  if (!index) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading the method graph…</div>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`border-b border-border/60 px-4 py-3 md:block md:px-6 md:py-4 ${showDetail ? 'hidden' : ''}`}>
        <p className="max-w-4xl text-[13px] text-muted-foreground md:text-sm">
          Every analysis HydroClaw runs is a path through this graph. Datasets produce typed data (for example daily discharge at a gauge);
          capabilities turn typed inputs into typed outputs; each capability holds established methods with their packages, references and
          the published values they were checked against. When you state a goal, the planner finds the cheapest path from available data
          and adds the checks each method's assumptions need.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {TOTALS.map(([k, label]) => (
            <span key={k} className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1 text-xs">
              <span className="font-semibold text-foreground">{index.totals[k]?.toLocaleString()}</span> <span className="text-muted-foreground">{label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className={`w-full min-w-0 flex-col border-border/60 md:flex md:w-80 md:border-r ${showDetail ? 'hidden' : 'flex'}`}>
          <div className="p-3">
            <div className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search capabilities (e.g. return level, tide, SPI)"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {domains.map((d) => {
              const isOpen = open[d.id] || !!query;
              return (
                <div key={d.id} className="mb-1">
                  <button onClick={() => setOpen((o) => ({ ...o, [d.id]: !isOpen }))}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-accent/60">
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    <span className="truncate">{d.label.split(':')[0]}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{d.capabilities.length}</span>
                  </button>
                  {isOpen && d.capabilities.map((c) => (
                    <button key={c.id} onClick={() => { setSelected(c.id); setShowDetail(true); }}
                      className={`ml-4 flex w-[calc(100%-1rem)] items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent/60 ${selected === c.id ? 'bg-accent' : ''}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] text-foreground">{c.label}</span>
                        <span className="block truncate font-mono text-[10.5px] text-muted-foreground">{c.id}
                          {c.layer && LAYER[c.layer] && <span className="ml-1.5 rounded-sm bg-accent px-1 font-sans text-accent-foreground">{LAYER[c.layer]}{c.status === 'proposed' ? ', proposed' : ''}</span>}</span>
                      </span>
                      <span className="mt-0.5 shrink-0 text-[10.5px] text-muted-foreground">{c.methods}{c.holes ? <span className="text-rose-500"> · {c.holes} open</span> : null}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </aside>

        <main className={`min-w-0 flex-1 overflow-y-auto p-4 md:block md:p-6 ${showDetail ? 'block' : 'hidden'}`}>
          <button onClick={() => setShowDetail(false)} className="hc-caps hc-link mb-3 text-[12.5px] md:hidden">← All capabilities</button>
          {loadingDetail && !detail ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : !detail ? (
            <p className="text-sm text-muted-foreground">Choose a capability.</p>
          ) : (
            <div className="space-y-6">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{detail.domain.replace('_', ' ')} · {detail.family}
                  {detail.layer && LAYER[detail.layer] && <> · added on {LAYER[detail.layer]}{detail.status === 'proposed' ? ' (proposed, not yet in the shared graph)' : ''}</>}</p>
                <h2 className="text-xl font-semibold text-foreground">{detail.label}</h2>
                <p className="font-mono text-xs text-muted-foreground">{detail.id}</p>
              </div>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Inputs and uses</h3>
                <p className="text-xs text-muted-foreground">One step each way. Links are shown only where the types name the same variables; inputs and analyses that accept any series are grouped.</p>
                <LayeredGraph nodes={graph.nodes} edges={graph.edges} columnLabels={NEIGHBOURHOOD_COLUMNS}onNodeClick={(id) => { if (labels.has(id)) setSelected(id); }} />
                <GraphLegend kinds={['data', 'transform', 'method', 'check', 'output', 'hole']} />
                {detail.feedsGeneric.length > 0 && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none">Generic analyses that also accept its output ({detail.feedsGeneric.length})</summary>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {detail.feedsGeneric.map((c) => (
                        <button key={c} onClick={() => setSelected(c)} title={c}
                          className="rounded-sm border border-border px-1.5 py-0.5 text-[11.5px] text-foreground hover:bg-accent">{labels.get(c) || c}</button>
                      ))}
                    </div>
                  </details>
                )}
              </section>

              <section className="grid gap-4 md:grid-cols-2">
                <Ports title="Inputs" ports={detail.in} />
                <Ports title="Outputs" ports={detail.out} />
              </section>

              {detail.assumptions.length > 0 && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Assumptions and their checks</h3>
                  <ul className="space-y-1 text-sm">
                    {detail.assumptions.map((a) => (
                      <li key={a.id}><span className="text-foreground">{a.id.replace(/_/g, ' ')}</span>
                        {a.tests.length ? <span className="text-muted-foreground"> — checked by {a.tests.map((t) => labels.get(t) || t).join(', ')}</span> : null}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section>
                <h3 className="mb-2 text-sm font-semibold">Methods</h3>
                <div className="space-y-3">
                  {detail.methods.map((m) => (
                    <div key={m.id} className="rounded-lg border border-border/60 p-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-medium text-foreground">{m.label}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{m.id}</span>
                        {!m.implementations.length && <span className="ml-auto rounded bg-rose-100 px-1.5 py-0.5 text-[10.5px] text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">no implementation yet</span>}
                      </div>
                      {m.procedure && <p className="mt-1 text-sm text-muted-foreground">{m.procedure}</p>}
                      {m.implementations.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.implementations.map((i) => <code key={i} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{i}</code>)}
                        </div>
                      )}
                      {(m.validation.length > 0 || m.references.length > 0) && (
                        <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                          {m.validation.map((v) => <div key={v}>Checked against: {v}</div>)}
                          {(m.citations || m.references.map((id) => ({ id, cite: null, url: null }))).map((r) => (
                            <div key={r.id}>{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="hc-link">{r.cite || r.id}</a> : r.cite || r.id}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Ports({ title, ports }: { title: string; ports: Record<string, string> }) {
  const entries = Object.entries(ports);
  return (
    <div className="rounded-lg border border-border/60 p-3">
      <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
      {!entries.length ? <p className="text-xs text-muted-foreground">None (a data source)</p> : (
        <ul className="space-y-1">
          {entries.map(([k, v]) => (
            <li key={k} className="text-xs"><span className="text-muted-foreground">{k}: </span><code className="break-all text-foreground">{v}</code></li>
          ))}
        </ul>
      )}
    </div>
  );
}
