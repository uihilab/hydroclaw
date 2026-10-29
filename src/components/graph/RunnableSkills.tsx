import { useEffect, useMemo, useState } from 'react';
import { authenticatedFetch } from '../../utils/api';

// Runnable skills: a method implementation wrapped in HydroClaw's contract
// (compute/skills, ~/.hydroclaw/skills, or built in a study by induction), so
// a plan step runs it without agent-written code. Grouped by where they live.

type Skill = {
  id: string; name: string; description: string; runtime: string; capabilities: string[]; method: string | null;
  references: string[]; validation: Record<string, unknown> | null; scope: string; status: string;
};
const SCOPE: Record<string, string> = { core: 'Built in', user: 'This instance', project: 'This study' };
const RUNTIME: Record<string, string> = { python: 'Python', r: 'R', node: 'JavaScript', shell: 'Shell' };

export default function RunnableSkills({ onCapability, projectPath }: { onCapability?: (id: string) => void; projectPath?: string }) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    authenticatedFetch(`/api/hydro-fetch/skills${projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : ''}`).then((r) => r.json())
      .then((d) => setSkills(d.skills || [])).catch((e) => setError(e.message));
  }, [projectPath]);
  const groups = useMemo(() => Object.entries(SCOPE).map(([k, label]) => [label, skills.filter((s) => (s.scope || 'core') === k)] as const)
    .filter(([, l]) => l.length), [skills]);

  if (error) return <p className="p-6 text-[13px] text-destructive">{error}</p>;
  return (
    <div className="h-full overflow-y-auto px-8 py-5">
      <p className="mb-5 max-w-4xl text-[13px] text-muted-foreground">
        A runnable skill wraps one implementation of a method so a plan step can run it directly. Most methods in the graph run through
        their package functions instead; a skill is added when a method needs adapting, comes from a repository rather than a package,
        or was built and validated in a study. Skills built in a study appear under <em>This study</em> there, and under
        <em> This instance</em> once promoted.
      </p>
      {groups.map(([label, list]) => (
        <section key={label} className="mb-6">
          <h3 className="hc-caps mb-2 text-[11px] text-muted-foreground/80">{label} · {list.length}</h3>
          <div className="divide-y divide-border border-y border-border">
            {list.map((s) => (
              <div key={s.id} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto] items-baseline gap-4 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-foreground">{s.name}</div>
                  <div className="truncate font-mono text-[10.5px] text-muted-foreground">{s.id}</div>
                </div>
                <div className="min-w-0 text-[12px] text-muted-foreground">
                  <div className="line-clamp-2">{s.description}</div>
                  {s.capabilities.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.capabilities.map((c) => (
                        <button key={c} onClick={() => onCapability?.(c)} className="rounded-sm border border-border px-1.5 py-px font-mono text-[10.5px] text-foreground hover:bg-accent">{c}</button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 whitespace-nowrap text-[11px]">
                  <span className="text-muted-foreground">{RUNTIME[s.runtime] || s.runtime}</span>
                  {s.validation ? <span className="rounded-sm bg-emerald-50 px-1.5 py-px text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">validated</span>
                    : <span className="rounded-sm bg-muted px-1.5 py-px text-muted-foreground">{s.status === 'core' ? 'not validated' : s.status}</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
