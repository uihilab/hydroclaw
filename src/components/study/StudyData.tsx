import { Fragment, useEffect, useMemo, useState } from 'react';
import { authenticatedFetch } from '../../utils/api';
import { queueWorkspaceQaDraft } from '../../utils/workspaceQa';
import type { Project } from '../../types/app';
import { AgentIcon, GaugeIcon } from '../icons/HydroIcons';

// A study's data, from the method graph: what is already in the study, and the
// graph's datasets with their coverage, access and the methods each one feeds.
// Fetching goes through the agent and HydroClaw's tools, so it is recorded.

type GraphDataset = {
  id: string; label: string; provider?: string; domain: string; produces: Record<string, string | { type: string }>;
  scope: string[]; coverage?: { space?: string; time?: string; resolution?: string } | null; license?: string | null; notes?: string[];
  auth: string; url?: string | null; fetch?: string; feeds: { id: string; label: string }[]; feedsCount: number;
};
type Registered = { id: string; scope?: string; format?: string; files?: number; sizeGB?: number | null; variables?: string[] };

const DOMAINS: [string, string][] = [['', 'All'], ['hydrology', 'Hydrology'], ['snow', 'Snow and ice'], ['flash_flood', 'Flash floods'],
  ['urban', 'Urban'], ['hydroclimate', 'Hydroclimate'], ['ocean_coastal', 'Ocean and coastal'], ['water_quality', 'Water quality'], ['geospatial', 'Geospatial']];
// Dataset access → the credential HydroClaw looks for on this machine (infra).
const CREDENTIAL: Record<string, { key: string; label: string }> = {
  earthdata: { key: 'nasa_earthdata', label: 'NASA Earthdata' },
  cds: { key: 'copernicus_cds', label: 'Copernicus CDS' },
  token: { key: 'noaa_cdo', label: 'an API token' },
  copernicusmarine: { key: 'copernicus_marine', label: 'Copernicus Marine' },
  form: { key: 'form', label: 'a request form' },
};

const sig = (v: string | { type: string }) => (typeof v === 'string' ? v : v.type);

export default function StudyData({ project }: { project: Project }) {
  const projectPath = project.fullPath || project.path || '';
  const [catalog, setCatalog] = useState<GraphDataset[] | null>(null);
  const [registered, setRegistered] = useState<Registered[]>([]);
  const [credentials, setCredentials] = useState<Record<string, boolean>>({});
  const [domain, setDomain] = useState('');
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [queued, setQueued] = useState<string | null>(null);

  useEffect(() => {
    const get = (u: string) => authenticatedFetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    get('/api/hydro-plan/graph?datasets=detail').then((d) => setCatalog(d?.datasets || []));
    get(`/api/hydro-plan/datasets?projectPath=${encodeURIComponent(projectPath)}`).then((d) => setRegistered(d?.datasets || []));
    get('/api/hydro-plan/infra').then((d) => setCredentials(d?.credentials || {}));
  }, [projectPath]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog || [])
      .filter((d) => !domain || d.domain === domain)
      .filter((d) => !openOnly || d.auth === 'none')
      .filter((d) => !q || `${d.label} ${d.provider} ${d.id} ${Object.values(d.produces).map(sig).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => a.domain.localeCompare(b.domain) || a.label.localeCompare(b.label));
  }, [catalog, domain, query, openOnly]);
  const current = list.find((d) => d.id === selected) || null;

  const access = (d: GraphDataset) => {
    if (d.auth === 'none') return { text: 'Open', ok: true };
    const c = CREDENTIAL[d.auth];
    const ready = c && credentials[c.key];
    return { text: ready ? `Signed in (${c.label})` : `Needs ${c?.label || d.auth}`, ok: !!ready };
  };

  const askToFetch = (d: GraphDataset) => {
    queueWorkspaceQaDraft(project.name, `Fetch ${d.label} (dataset ${d.id}, capability ${d.fetch}) for this study's scope with the HydroClaw tools, register it as a study dataset, and report its coverage and gaps.`);
    window.dispatchEvent(new Event('hydroclaw:open-agent'));
    setQueued(d.id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col px-6 py-4">
      {/* What the study holds, and what this machine can reach. */}
      <div className="hc-caps mb-3 grid gap-x-8 gap-y-1 border-b border-border pb-3 text-[12.5px] cq-md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <span className="mr-2 inline-flex items-center gap-1.5 font-semibold"><GaugeIcon size={14} />In this study</span>
          <span className="normal-case text-muted-foreground">
            {registered.length ? registered.map((r) => `${r.id}${r.files ? ` (${r.files} files)` : ''}`).join(' · ')
              : 'no datasets registered yet: a plan fetches what it needs when it runs, or fetch one below'}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-4 normal-case text-muted-foreground">
          <span className="hc-caps font-semibold text-foreground">Sign-ins</span>
          {Object.entries(CREDENTIAL).filter(([, c]) => c.key in credentials).map(([k, c]) => (
            <span key={k}>{c.label}: <span className={credentials[c.key] ? 'text-primary' : ''}>{credentials[c.key] ? 'present' : 'not set'}</span></span>
          ))}
          {catalog && <span>{catalog.length} datasets, {catalog.filter((d) => d.auth === 'none').length} open</span>}
        </div>
      </div>
      <main className="flex min-h-0 flex-1 flex-col">
        <div className="hc-caps flex flex-wrap items-baseline gap-x-5 gap-y-2 border-b border-border pb-2.5 text-[13px]">
          {DOMAINS.map(([id, label]) => (
            <button key={id} onClick={() => setDomain(id)} aria-current={domain === id ? 'page' : undefined} className="hc-link">{label}</button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} className="h-3 w-3 accent-[hsl(var(--primary))]" />Open data only
          </label>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search datasets or variables"
            className="w-56 border-0 border-b border-border bg-transparent px-0 py-0.5 text-[13px] normal-case outline-none placeholder:text-muted-foreground focus:border-foreground" />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {!catalog ? <p className="py-6 text-sm text-muted-foreground">Loading the datasets of the method graph…</p> : (
            <table className="w-full border-collapse text-sm">
              <tbody>
                {list.map((d) => {
                  const a = access(d);
                  const on = selected === d.id;
                  return (
                    <Fragment key={d.id}>
                      <tr onClick={() => setSelected(on ? null : d.id)} className={`cursor-pointer border-b border-border/70 align-baseline ${on ? 'bg-accent/50' : 'hover:bg-accent/30'}`}>
                        <td className="py-2 pr-4"><div className="font-medium text-foreground">{d.label}</div><div className="text-[12px] text-muted-foreground">{d.provider}</div></td>
                        <td className="hidden py-2 pr-4 text-[12.5px] text-muted-foreground 2xl:table-cell">{d.coverage?.space}{d.coverage?.time ? ` · ${d.coverage.time}` : ''}</td>
                        <td className="py-2 pr-4 text-[12.5px] text-muted-foreground">{d.coverage?.resolution}</td>
                        <td className={`hc-caps whitespace-nowrap py-2 text-right text-[12px] ${a.ok ? 'text-primary' : 'text-muted-foreground'}`}>{a.text}</td>
                      </tr>
                      {on && (
                        <tr className="border-b border-border">
                          <td colSpan={4} className="py-3">
                            <div className="grid gap-4 cq-md:grid-cols-2">
                              <div className="space-y-1.5 text-[12.5px]">
                                <div className="hc-caps text-[12px] font-semibold">Produces</div>
                                {Object.entries(d.produces).map(([k, v]) => <div key={k}><span className="text-muted-foreground">{k}: </span><code className="font-mono text-[11.5px]">{sig(v)}</code></div>)}
                                {d.scope.length > 0 && <div className="text-muted-foreground">Needs from the scope: {d.scope.join(', ')}</div>}
                                {d.license && <div className="text-muted-foreground">Licence: {d.license}</div>}
                                {(d.notes || []).length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">{d.notes!.map((n) => <li key={n}>{n}</li>)}</ul>}
                                {d.url && <div className="truncate text-muted-foreground">Service: <span className="font-mono text-[11px]">{d.url}</span></div>}
                              </div>
                              <div className="space-y-1.5 text-[12.5px]">
                                <div className="hc-caps text-[12px] font-semibold">Feeds {d.feedsCount} methods</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {d.feeds.map((f) => <span key={f.id} title={f.id} className="border border-border px-1.5 py-0.5 text-[11.5px]">{f.label}</span>)}
                                  {d.feedsCount > d.feeds.length && <span className="px-1 text-[11.5px] text-muted-foreground">and {d.feedsCount - d.feeds.length} more</span>}
                                </div>
                              </div>
                            </div>
                            <div className="mt-3 flex items-center gap-3">
                              <button onClick={() => askToFetch(d)} disabled={!a.ok}
                                className="hc-caps flex items-center gap-1.5 border border-foreground px-3 py-1.5 text-[12px] hover:bg-foreground hover:text-background disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground disabled:hover:bg-transparent">
                                <AgentIcon size={14} />Ask the agent to fetch it
                              </button>
                              {!a.ok && <span className="text-[12px] text-muted-foreground">Add the credential in Settings first.</span>}
                              {queued === d.id && <span className="text-[12px] text-primary">The request is in the agent's message box: choose a model and send.</span>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>
    </div>
  );
}
