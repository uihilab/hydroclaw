import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// Data retrieval HydroClaw can actually run: every fetch.* capability with
// its ranked options (HydroClaw skills and established packages), as the
// planner sees them. Analysis plans pick from exactly this list.

type Option = { kind: string; key: string; runtime: string; method: string; availability: string; validated: boolean; established?: boolean };
type Capability = { id: string; label: string; options: Option[] };

const RUNTIME_NAME: Record<string, string> = { python: 'Python', r: 'R', node: 'JavaScript' };

export const RetrievalTools: React.FC = () => {
  const [caps, setCaps] = useState<Capability[] | null>(null);

  useEffect(() => {
    authenticatedFetch('/api/hydro-plan/capabilities')
      .then((r) => r.json())
      .then((d) => setCaps((d.capabilities || []).filter((c: Capability) => c.id.startsWith('fetch.') && c.options.length)))
      .catch(() => setCaps([]));
  }, []);

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Download className="h-4 w-4" />Retrieval tools available to plans</h3>
        <span className="text-xs text-muted-foreground">The agent runs these; results land in Data/raw with a run record</span>
      </div>
      {!caps ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {caps.map((c) => (
            <div key={c.id} className="rounded-lg border border-border bg-background p-3">
              <div className="text-sm font-medium text-foreground">{c.label}</div>
              <ul className="mt-2 space-y-1.5">
                {c.options.slice(0, 4).map((o) => (
                  <li key={o.key} className="flex items-start gap-2 text-xs">
                    <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">{RUNTIME_NAME[o.runtime] || o.runtime}</span>
                    <div className="min-w-0">
                      <span className="font-mono text-foreground">{o.key}</span>
                      {o.validated && <CheckCircle2 className="ml-1 inline h-3.5 w-3.5 text-emerald-600" aria-label="validated" />}
                      <span className="text-muted-foreground"> · {o.availability === 'ready' ? 'ready' : o.availability === 'installs_on_first_use' ? 'installs on first use' : 'needs install'}</span>
                      <div className="line-clamp-2 text-muted-foreground">{o.method}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default RetrievalTools;
