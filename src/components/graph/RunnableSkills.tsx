import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// What runs without agent-written code, per capability: library entries (one package function
// called through the generic caller of its runtime, or a reviewed script) and runnable skills
// (an implementation wrapped in HydroClaw's contract), with what each was tested on. The
// capability's methods that have neither are listed, so gaps are visible.

export type Runnable = {
  kind: 'call' | 'script' | 'skill'; id: string; method: string | null; label: string; description?: string;
  runtime: string; packages: string[]; target: string; needs: string[]; tested: string | null; references: string[]; scope?: string;
};
export type RunnableCap = { id: string; label: string; domain: string; methods: number; runnable: Runnable[]; pending: { id: string; label: string }[] };
type Data = { domains: { id: string; label: string }[]; capabilities: RunnableCap[] };

const DOMAIN_ORDER = ['hydrology', 'snow', 'flash_flood', 'urban', 'hydroclimate', 'ocean_coastal', 'water_quality', 'geospatial', 'statistics', 'glue'];
const KIND: Record<Runnable['kind'], string> = { call: 'Package call', script: 'Library script', skill: 'Skill' };
const RUNTIME: Record<string, string> = { python: 'Python', r: 'R', node: 'JavaScript', javascript: 'JavaScript', shell: 'Shell' };
const SCOPE: Record<string, string> = { user: 'this instance', project: 'this study' };

export default function RunnableSkills({ onCapability, projectPath }: { onCapability?: (id: string) => void; projectPath?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [onlyRunnable, setOnlyRunnable] = useState(true);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    authenticatedFetch(`/api/hydro-plan/runnable${projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : ''}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(setData).catch((e) => setError(e.message));
  }, [projectPath]);

  const domains = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return [...data.domains].sort((a, b) => DOMAIN_ORDER.indexOf(a.id) - DOMAIN_ORDER.indexOf(b.id)).map((d) => {
      const all = data.capabilities.filter((c) => c.domain === d.id);
      const caps = all.filter((c) => (!onlyRunnable || c.runnable.length) && (!q || `${c.id} ${c.label} ${c.runnable.map((r) => `${r.label} ${r.target} ${r.packages.join(' ')}`).join(' ')}`.toLowerCase().includes(q)))
        .sort((a, b) => b.runnable.length - a.runnable.length || a.label.localeCompare(b.label));
      return { ...d, caps, total: all.length, runnable: all.filter((c) => c.runnable.length).length };
    });
  }, [data, query, onlyRunnable]);

  const totals = useMemo(() => {
    const rs = (data?.capabilities || []).flatMap((c) => c.runnable);
    const count = (k: Runnable['kind']) => new Set(rs.filter((r) => r.kind === k).map((r) => r.id)).size;
    return { call: count('call'), script: count('script'), skill: count('skill'),
      tested: new Set(rs.filter((r) => r.tested).map((r) => r.id)).size, all: new Set(rs.map((r) => r.id)).size };
  }, [data]);

  const cap = data?.capabilities.find((c) => c.id === selected) || null;

  if (error) return <p className="p-6 text-[13px] text-destructive">Could not load what runs: {error}</p>;
  if (!data) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading…</div>;

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-80 shrink-0 flex-col border-r border-border/60">
        <div className="space-y-2 p-3">
          <div className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search capabilities, methods, packages"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
          <label className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground">
            <input type="checkbox" checked={onlyRunnable} onChange={(e) => setOnlyRunnable(e.target.checked)} />
            Only capabilities that run
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {domains.map((d) => {
            const isOpen = open[d.id] ?? !!query;
            return (
              <div key={d.id} className="mb-1">
                <button onClick={() => setOpen((o) => ({ ...o, [d.id]: !isOpen }))}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-accent/60">
                  {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  <span className="truncate">{d.label.split(':')[0]}</span>
                  <span className="ml-auto text-xs tabular-nums text-muted-foreground">{d.runnable}/{d.total}</span>
                </button>
                {isOpen && d.caps.map((c) => (
                  <button key={c.id} onClick={() => setSelected(c.id)}
                    className={`ml-4 flex w-[calc(100%-1rem)] items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent/60 ${selected === c.id ? 'bg-accent' : ''}`}>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[13px] ${c.runnable.length ? 'text-foreground' : 'text-muted-foreground'}`}>{c.label}</span>
                      <span className="block truncate font-mono text-[10.5px] text-muted-foreground">{c.id}</span>
                    </span>
                    <span className="mt-0.5 shrink-0 text-[10.5px] tabular-nums text-muted-foreground">{c.runnable.length || '–'}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto px-6 pb-6">
        {!cap ? (
          <div className="max-w-3xl pt-5">
            <p className="text-[13px] text-muted-foreground">
              A plan step runs one of these directly, without code written by the agent. A <b className="font-medium text-foreground">package call</b> runs one
              function of an established package through the generic caller of its runtime; a <b className="font-medium text-foreground">library script</b> is
              a reviewed script for a method that needs more than one call; a <b className="font-medium text-foreground">skill</b> wraps an implementation
              with its own inputs and outputs. Where a capability has none, the agent proposes code, which is checked before it runs.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {[[totals.all, 'runnable'], [totals.call, 'package calls'], [totals.script, 'library scripts'], [totals.skill, 'skills'], [totals.tested, 'with a recorded test']].map(([n, l]) => (
                <span key={l as string} className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1 text-xs">
                  <span className="font-semibold text-foreground">{n}</span> <span className="text-muted-foreground">{l}</span>
                </span>
              ))}
            </div>
            <h3 className="hc-caps mb-2 mt-6 text-[11px] text-muted-foreground">Capabilities that run, per domain</h3>
            <div className="space-y-1.5">
              {domains.map((d) => (
                <div key={d.id} className="flex items-center gap-3 text-[12.5px]">
                  <span className="w-56 truncate text-foreground">{d.label.split(':')[0]}</span>
                  <span className="h-1.5 flex-1 bg-muted"><span className="block h-full bg-primary" style={{ width: `${(100 * d.runnable) / Math.max(1, d.total)}%` }} /></span>
                  <span className="w-14 text-right tabular-nums text-muted-foreground">{d.runnable}/{d.total}</span>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[13px] text-muted-foreground">Choose a capability to see what runs it and what each was tested on.</p>
          </div>
        ) : (
          <div className="max-w-4xl">
            <header className="sticky top-0 z-10 border-b border-border bg-background pb-3 pt-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">{data.domains.find((d) => d.id === cap.domain)?.label.split(':')[0] || cap.domain}</p>
              <h2 className="text-xl font-semibold text-foreground">{cap.label}</h2>
              <div className="flex flex-wrap items-baseline gap-x-3 text-xs text-muted-foreground">
                <span className="font-mono">{cap.id}</span>
                <span>{cap.runnable.length} runnable · {cap.methods} {cap.methods === 1 ? 'method' : 'methods'} in the graph</span>
                {onCapability && <button onClick={() => onCapability(cap.id)} className="hc-link underline-offset-2 hover:underline">Open in the method graph</button>}
              </div>
            </header>
            <div className="space-y-3 pt-4">
              {!cap.runnable.length && <p className="text-sm text-muted-foreground">Nothing runs this capability yet.</p>}
              {cap.runnable.map((r) => (
                <div key={`${r.kind}:${r.id}`} className="rounded-lg border border-border/60 p-3">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium text-foreground">{r.label}</span>
                    <span className="text-[11.5px] text-muted-foreground">{KIND[r.kind]} · {RUNTIME[r.runtime] || r.runtime}{r.scope && SCOPE[r.scope] ? ` · ${SCOPE[r.scope]}` : ''}</span>
                  </div>
                  {r.description && <p className="mt-1 text-[13px] text-muted-foreground">{r.description}</p>}
                  <dl className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
                    <dt className="text-muted-foreground">{r.kind === 'call' ? 'Calls' : r.kind === 'script' ? 'Script' : 'Skill'}</dt>
                    <dd><code className="break-all text-foreground">{r.target}</code></dd>
                    {r.packages.length > 0 && <><dt className="text-muted-foreground">Packages</dt><dd className="text-foreground">{r.packages.join(', ')}</dd></>}
                    {r.needs.length > 0 && <><dt className="text-muted-foreground">Inputs</dt><dd className="font-mono text-[12px] text-foreground">{r.needs.join(', ')}</dd></>}
                    {r.method && r.kind !== 'skill' && <><dt className="text-muted-foreground">Method</dt><dd className="font-mono text-[12px] text-muted-foreground">{r.id}</dd></>}
                    <dt className="text-muted-foreground">Tested</dt>
                    <dd className={r.tested ? 'text-foreground' : 'text-muted-foreground'}>{r.tested || 'Not yet checked against a reference'}</dd>
                  </dl>
                </div>
              ))}
              {cap.pending.length > 0 && (
                <section className="pt-2">
                  <h3 className="mb-1.5 text-sm font-semibold">Methods that do not run yet ({cap.pending.length})</h3>
                  <p className="mb-2 text-xs text-muted-foreground">In the graph with their references, but with no package call, script or skill; a plan that needs one asks the agent for code, which is checked before it runs.</p>
                  <ul className="space-y-0.5 text-[12.5px]">
                    {cap.pending.map((m) => <li key={m.id}><span className="text-foreground">{m.label}</span> <span className="font-mono text-[11px] text-muted-foreground">{m.id}</span></li>)}
                  </ul>
                </section>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
