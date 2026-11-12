import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';
import type { RunnableCap } from './RunnableSkills';

// Agent procedures (skills/<name>/SKILL.md): what the agent reads to choose methods, check
// assumptions and report. They compute nothing: each routes to method-graph capabilities. The
// page shows, for the chosen procedure, every capability it routes to with what runs it (from
// the method library and the runnable skills), the methods with no tool yet, and its guidance
// section by section.

type Skill = { name: string; title?: string; description: string; group?: string; tools: string[]; gaps?: string; lines?: number; kind?: 'capability'; domain?: string | null };
type Domain = { id: string; label: string };
// Domain procedures are reached through their domain in the capability list; only the workflow ones are listed apart.
const GROUP_ORDER = ['Writing and review'];
const DOMAIN_ORDER = ['hydrology', 'snow', 'flash_flood', 'urban', 'hydroclimate', 'ocean_coastal', 'water_quality', 'geospatial', 'statistics', 'glue'];
const KIND: Record<string, string> = { call: 'package call', script: 'library script', skill: 'skill' };
const SECTION_TITLE: Record<string, string> = { Tools: 'Capabilities by family' };

// The markdown split into its "## " sections; the generated What runs section is left out
// (the table shows it) and the "No tool yet" note is taken out to be shown on its own.
function parse(md: string) {
  const body = md.replace(/^---[\s\S]*?---\s*/, '').replace(/<!-- what-runs:start -->[\s\S]*?<!-- what-runs:end -->/g, '').replace(/<!--[\s\S]*?-->/g, '');
  let gap = '';
  const sections: { title: string; text: string }[] = [];
  const intro: string[] = [];
  let cur: { title: string; text: string } | null = null;
  for (const line of body.split(/\r?\n/)) {
    if (/^#\s/.test(line)) continue;
    const h = /^##\s+(.+)$/.exec(line);
    if (h) { cur = { title: h[1].trim(), text: '' }; sections.push(cur); continue; }
    if (/^No tool yet/i.test(line.trim())) { gap = line.trim().replace(/^No tool yet[^:]*:\s*/i, ''); continue; }
    if (cur) cur.text += `${line}\n`; else intro.push(line);
  }
  return { intro: intro.join('\n').trim(), gap, sections: sections.filter((s) => s.text.trim()) };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const prose = 'prose prose-sm max-w-none dark:prose-invert prose-headings:font-semibold prose-p:my-1.5 prose-li:my-0.5 prose-table:text-[12.5px] prose-th:font-semibold prose-code:text-[12px] prose-code:before:content-none prose-code:after:content-none';

export default function AgentSkills({ onCapability }: { onCapability?: (id: string) => void } = {}) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [caps, setCaps] = useState<Map<string, RunnableCap>>(new Map());
  const [domains, setDomains] = useState<Domain[]>([]);
  // One procedure per capability, generated from the graph and the library; read on demand.
  const [capProcs, setCapProcs] = useState<Skill[]>([]);
  const [openDomain, setOpenDomain] = useState<Record<string, boolean>>({});
  // 'd:<name>' for a domain procedure, 'c:<capability id>' for a capability procedure
  const [selected, setSelected] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    authenticatedFetch('/api/skills').then((r) => r.json()).then((list) => {
      if (!Array.isArray(list)) throw new Error(list?.error || 'Could not list the procedures');
      setSkills(list);
    }).catch((e) => setError(e.message));
    authenticatedFetch('/api/skills/capabilities').then((r) => r.json()).then((l) => setCapProcs(Array.isArray(l) ? l : [])).catch(() => {});
    authenticatedFetch('/api/hydro-plan/runnable').then((r) => r.json()).then((d) => {
      setCaps(new Map((d.capabilities || []).map((c: RunnableCap) => [c.id, c])));
      setDomains(d.domains || []);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selected) return;
    setMarkdown('');
    const [k, name] = [selected.slice(0, 1), selected.slice(2)];
    authenticatedFetch(k === 'c' ? `/api/skills/capabilities/${encodeURIComponent(name)}` : `/api/skills/${name}`).then((r) => r.json()).then((d) => setMarkdown(d.markdown || '')).catch((e) => setError(e.message));
  }, [selected]);

  const runs = (id: string) => (caps.get(id)?.runnable.length || 0) > 0;
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GROUP_ORDER.map((g) => [g, skills.filter((s) => s.group === g && (!q || `${s.name} ${s.title} ${s.description} ${s.tools.join(' ')}`.toLowerCase().includes(q)))] as const)
      .filter(([, l]) => l.length);
  }, [skills, query]);
  const capGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...domains].sort((a, b) => DOMAIN_ORDER.indexOf(a.id) - DOMAIN_ORDER.indexOf(b.id)).map((d) => ({
      ...d, list: capProcs.filter((c) => c.domain === d.id && (!q || `${c.name} ${c.title} ${c.description}`.toLowerCase().includes(q))),
      total: capProcs.filter((c) => c.domain === d.id).length,
    })).filter((d) => d.list.length);
  }, [capProcs, domains, query]);

  // How much of each domain the procedures name, and how much of that runs.
  const coverage = useMemo(() => {
    const all = [...caps.values()];
    return [...domains].sort((a, b) => DOMAIN_ORDER.indexOf(a.id) - DOMAIN_ORDER.indexOf(b.id)).map((d) => {
      const inDomain = all.filter((c) => c.domain === d.id);
      return { id: d.id, label: d.label.split(':')[0], total: inDomain.length, run: inDomain.filter((c) => c.runnable.length).length };
    });
  }, [caps, domains]);
  const domainProc = (id: string) => skills.find((s) => s.domain === id);
  const isDomain = (s: Skill | null) => s?.group === 'Domain';

  const current = (selected?.startsWith('c:') ? capProcs.find((s) => `c:${s.name}` === selected) : skills.find((s) => `d:${s.name}` === selected)) || null;
  const isCap = current?.kind === 'capability';
  const doc = useMemo(() => parse(markdown), [markdown]);

  if (error) return <p className="p-6 text-[13px] text-destructive">{error}</p>;
  if (!skills.length) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading…</div>;

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-80 shrink-0 flex-col border-r border-border/60">
        <div className="p-3">
          <div className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search procedures or capabilities"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {groups.map(([group, list]) => (
            <div key={group} className="mb-3">
              <div className="hc-caps px-2 pb-1 text-[11px] text-muted-foreground">{group}</div>
              {list.map((s) => {
                const r = s.tools.filter(runs).length;
                return (
                  <button key={s.name} onClick={() => setSelected(`d:${s.name}`)}
                    className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent/60 ${selected === `d:${s.name}` ? 'bg-accent' : ''}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-foreground">{s.title || s.name}</span>
                      <span className="block truncate font-mono text-[10.5px] text-muted-foreground">{s.name}</span>
                    </span>
                    <span className="mt-0.5 shrink-0 text-[10.5px] tabular-nums text-muted-foreground">{s.tools.length ? `${r}/${s.tools.length}` : '–'}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {capGroups.length > 0 && (
            <div className="mt-2 border-t border-border/60 pt-3">
              <div className="hc-caps px-2 pb-1 text-[11px] text-muted-foreground">Domains and their capabilities · {capProcs.length}</div>
              {capGroups.map((d) => {
                const isOpen = openDomain[d.id] ?? (!!query.trim() || capProcs.some((c) => `c:${c.name}` === selected && c.domain === d.id));
                return (
                  <div key={d.id} className="mb-1">
                    <button onClick={() => { const p = domainProc(d.id); const sel = p && selected === `d:${p.name}`; setOpenDomain((o) => ({ ...o, [d.id]: sel ? !isOpen : true })); if (p) setSelected(`d:${p.name}`); }}
                      title="Open the domain procedure: its capabilities by family and the points that span them"
                      className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-accent/60 ${domainProc(d.id) && selected === `d:${domainProc(d.id)!.name}` ? 'bg-accent' : ''}`}>
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      <span className="truncate">{d.label.split(':')[0]}</span>
                      <span className="ml-auto text-xs tabular-nums text-muted-foreground">{query.trim() ? `${d.list.length}/` : ''}{d.total}</span>
                    </button>
                    {isOpen && d.list.map((c) => (
                      <button key={c.name} onClick={() => setSelected(`c:${c.name}`)}
                        className={`ml-4 flex w-[calc(100%-1rem)] items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent/60 ${selected === `c:${c.name}` ? 'bg-accent' : ''}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] text-foreground">{c.title}</span>
                          <span className="block truncate font-mono text-[10.5px] text-muted-foreground">{c.name}</span>
                        </span>
                        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${runs(c.name) ? 'bg-primary' : 'border border-muted-foreground'}`} title={runs(c.name) ? 'Runs without agent-written code' : 'Nothing runs yet'} />
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto px-6 pb-8">
        {!current ? (
          <div className="max-w-3xl pt-5">
            <p className="text-[13px] text-muted-foreground">
              Procedures are what the agent reads before it plans, and each statement sits in one place. A capability's procedure holds everything
              about it: inputs and parameters, each method with when to use it, its references, validation and what runs it, the assumption and data
              checks, what to report, and the pitfalls. A domain's procedure lists its capabilities by family with the points that span a family.
              Both are generated from the method graph; the agent reads a capability's through <code className="text-[12px]">describe_capability</code>.
              The writing and review procedures describe a stage of work and point to the capabilities for what to check and report.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {[[skills.filter((s) => s.group === 'Domain').length, 'domain procedures'], [capProcs.length, 'capability procedures'],
                [[...caps.values()].filter((c) => c.runnable.length).length, 'capabilities run without agent-written code'],
                [skills.filter((s) => s.group !== 'Domain').length, 'writing and review procedures']].map(([n, l]) => (
                <span key={l as string} className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1 text-xs">
                  <span className="font-semibold text-foreground">{n}</span> <span className="text-muted-foreground">{l}</span>
                </span>
              ))}
            </div>
            <h3 className="hc-caps mb-2 mt-6 text-[11px] text-muted-foreground">Capabilities per domain, and how many run</h3>
            <div className="space-y-1.5">
              {coverage.map((d) => (
                <div key={d.id} className="flex items-center gap-3 text-[12.5px]">
                  <span className="w-56 truncate text-foreground">{d.label}</span>
                  <span className="relative h-1.5 flex-1 bg-muted">
                    <span className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${(100 * d.run) / Math.max(1, d.total)}%` }} />
                  </span>
                  <span className="w-24 text-right tabular-nums text-muted-foreground">{d.run} of {d.total} run</span>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[13px] text-muted-foreground">Choose a domain to see its capabilities by family, or a capability to see its procedure.</p>
          </div>
        ) : (
          <div className="max-w-4xl">
            <header className="sticky top-0 z-10 border-b border-border bg-background pb-3 pt-5">
              <h2 className="text-xl font-semibold text-foreground">{current.title || current.name}</h2>
              <p className="font-mono text-xs text-muted-foreground">{current.name}{isCap ? ' · capability procedure' : ''}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{current.description}</p>
              {markdown && (
                <nav className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
                  {current.tools.length > 0 && !isDomain(current) && <a href="#proc-caps" className="hc-link">{isCap ? "What runs it" : "Capabilities"}</a>}
                  {doc.sections.map((s) => <a key={s.title} href={`#proc-${slug(s.title)}`} className="hc-link">{SECTION_TITLE[s.title] || s.title}</a>)}
                </nav>
              )}
            </header>
            {!markdown ? <Loader2 className="mt-4 h-4 w-4 animate-spin text-muted-foreground" /> : (
              <div className="space-y-6 pt-4">
                {doc.intro && <div className={prose}><ReactMarkdown remarkPlugins={[remarkGfm]}>{doc.intro}</ReactMarkdown></div>}
                {current.tools.length > 0 && !isDomain(current) && (
                  <section id="proc-caps" className="scroll-mt-40">
                    <h3 className="mb-1 text-sm font-semibold">{isCap ? 'What runs it' : 'Capabilities it routes to'}</h3>
                    <p className="mb-2 text-xs text-muted-foreground">{isCap ? 'Click to open it in the method graph.' : `${current.tools.filter(runs).length} of ${current.tools.length} run without agent-written code. Click one to see its own procedure.`}</p>
                    <div className="divide-y divide-border/60 rounded-md border border-border/60">
                      {current.tools.map((id) => {
                        const c = caps.get(id);
                        const rs = c?.runnable || [];
                        return (
                          <button key={id} onClick={() => (isCap || !capProcs.some((c) => c.name === id) ? onCapability?.(id) : setSelected(`c:${id}`))} className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4 px-3 py-2 text-left hover:bg-accent/50">
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] text-foreground">{c?.label || id}</span>
                              <span className="block truncate font-mono text-[10.5px] text-muted-foreground">{id}</span>
                            </span>
                            <span className="min-w-0 text-[12px]">
                              {rs.length ? [...new Map(rs.map((r) => [`${r.kind}:${r.kind === 'skill' ? r.id : r.method || r.id}`, r])).values()].map((r) => (
                                <span key={`${r.kind}:${r.id}`} className="mr-3 inline-flex items-center gap-1.5 whitespace-nowrap">
                                  <span className={`h-1.5 w-1.5 rounded-full ${r.tested ? 'bg-primary' : 'border border-primary'}`} />
                                  <code className="text-foreground">{r.kind === 'skill' ? r.id : (r.method || r.id)}</code>
                                  <span className="text-muted-foreground">{KIND[r.kind]}{r.tested ? ', tested' : ''}</span>
                                </span>
                              )) : <span className="text-muted-foreground">Nothing runs yet</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
                {doc.gap && (
                  <p className="border-l-2 border-border pl-3 text-[12.5px] text-muted-foreground">
                    <span className="hc-caps mr-1.5 text-[11px] text-foreground">No tool yet</span>
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ p: ({ children }) => <>{children}</> }}>{doc.gap}</ReactMarkdown>
                  </p>
                )}
                {doc.sections.map((s) => (
                  <section key={s.title} id={`proc-${slug(s.title)}`} className="scroll-mt-40">
                    <h3 className="mb-1.5 text-sm font-semibold">{SECTION_TITLE[s.title] || s.title}</h3>
                    <div className={prose}><ReactMarkdown remarkPlugins={[remarkGfm]}>{s.text}</ReactMarkdown></div>
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
