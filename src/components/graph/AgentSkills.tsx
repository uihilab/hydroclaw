import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { authenticatedFetch } from '../../utils/api';

// The agent skills (skills/<name>/SKILL.md): short procedures an agent reads
// when a task needs them. Each names the graph capabilities it routes to, so
// computation stays in the method graph; gaps are methods with no tool yet.

type Skill = { name: string; description: string; group: string; tools: string[]; gaps: string; lines: number };
const GROUP_ORDER = ['Data', 'Analysis', 'Spatial and figures', 'Writing and review'];

type Domain = { id: string; label: string; capabilities: { id: string }[] };

export default function AgentSkills({ onCapability }: { onCapability?: (id: string) => void } = {}) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    authenticatedFetch('/api/skills').then((r) => r.json()).then((list) => {
      if (!Array.isArray(list)) throw new Error(list?.error || 'Could not list skills');
      setSkills(list);
      setSelected((s) => s || list[0]?.name || null);
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    authenticatedFetch('/api/hydro-plan/graph?index=1').then((r) => r.json()).then((d) => setDomains(d.domains || [])).catch(() => {});
  }, []);

  // How much of each domain the procedures name; low coverage means the agent has no guidance there.
  const coverage = useMemo(() => {
    const named = new Set(skills.flatMap((s) => s.tools));
    return domains.filter((d) => d.id !== 'glue').map((d) => ({ label: d.label.split(':')[0], n: d.capabilities.length, k: d.capabilities.filter((c) => named.has(c.id)).length }))
      .sort((a, b) => a.k / a.n - b.k / b.n);
  }, [skills, domains]);

  useEffect(() => {
    if (!selected) return;
    setMarkdown('');
    authenticatedFetch(`/api/skills/${selected}`).then((r) => r.json())
      .then((d) => setMarkdown((d.markdown || '').replace(/^---[\s\S]*?---\s*/, '')))
      .catch((e) => setError(e.message));
  }, [selected]);

  const groups = useMemo(() => GROUP_ORDER.map((g) => [g, skills.filter((s) => s.group === g)] as const).filter(([, l]) => l.length), [skills]);
  const current = skills.find((s) => s.name === selected);

  if (error) return <p className="p-6 text-[13px] text-destructive">{error}</p>;
  return (
    <div className="flex h-full min-h-0">
      <nav className="w-80 shrink-0 overflow-y-auto border-r border-border px-5 py-4">
        <p className="mb-4 text-[12.5px] text-muted-foreground">
          Linked into every study. The agent sees each name and description, and reads a procedure only when its task needs it.
        </p>
        {coverage.length > 0 && (
          <div className="mb-5 space-y-1">
            <div className="hc-caps text-[11px] text-muted-foreground/80">Capabilities named, per domain</div>
            {coverage.map((c) => (
              <div key={c.label} className="flex items-center gap-2 text-[11.5px]">
                <span className="w-36 truncate text-foreground/85">{c.label}</span>
                <span className="h-1.5 flex-1 bg-muted"><span className={`block h-full ${c.k / c.n < 0.3 ? 'bg-rose-500' : 'bg-primary'}`} style={{ width: `${(100 * c.k) / c.n}%` }} /></span>
                <span className="w-12 text-right tabular-nums text-muted-foreground">{c.k}/{c.n}</span>
              </div>
            ))}
          </div>
        )}
        {groups.map(([group, list]) => (
          <div key={group} className="mb-5">
            <div className="hc-caps mb-1 text-[11px] text-muted-foreground/80">{group}</div>
            {list.map((s) => (
              <button key={s.name} onClick={() => setSelected(s.name)}
                className={`block w-full border-l-2 py-1.5 pl-2.5 text-left ${selected === s.name ? 'border-primary' : 'border-transparent hover:border-border'}`}>
                <span className={`block text-[13px] ${selected === s.name ? 'font-semibold text-foreground' : 'text-foreground/90'}`}>{s.name.replace(/^hydro-/, '')}</span>
                <span className="block text-[11.5px] text-muted-foreground">{s.tools.length} capabilities{s.gaps ? ' · has gaps' : ''}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto px-8 py-5">
        {current && (
          <header className="mb-5 border-b border-border pb-4">
            <h2 className="hc-wordmark text-[22px] text-foreground">{current.name}</h2>
            <p className="mt-1 max-w-3xl text-[13px] text-muted-foreground">{current.description}</p>
            {current.tools.length > 0 && (
              <div className="mt-3 flex flex-wrap items-baseline gap-1.5 text-[11.5px]">
                <span className="hc-caps mr-1 text-muted-foreground/80">Routes to</span>
                {current.tools.map((t) => <button key={t} onClick={() => onCapability?.(t)} className="border border-border px-1.5 py-0.5 font-mono hover:bg-accent">{t}</button>)}
              </div>
            )}
            {current.gaps && (
              <p className="mt-2 max-w-3xl border-l-2 border-amber-500 pl-2.5 text-[12px] text-muted-foreground">
                <span className="hc-caps mr-1 text-foreground">No tool yet</span>{current.gaps.replace(/`/g, '')}
              </p>
            )}
          </header>
        )}
        <article className="prose prose-sm max-w-3xl dark:prose-invert prose-headings:font-semibold prose-table:text-[12.5px] prose-code:before:content-none prose-code:after:content-none">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
        </article>
      </main>
    </div>
  );
}
