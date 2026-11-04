import { useState, useCallback, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { ExternalLink, Loader2, RefreshCw, Search, Sparkles } from 'lucide-react';
import { authenticatedFetch } from '../../../utils/api.js';

// Literature: recent papers from a few water-research sources, fetched and
// kept by the server (fetched again after six hours or on Refresh), with
// topic filters and a short digest written by the fastest model available
// (cached per list of papers).

interface Paper {
  id: string;
  title: string;
  summary: string;
  authors: string[];
  link: string;
  published: string;
  source: string;
  journal: string;
}

type LiteratureSource = 'eartharxiv' | 'hess' | 'wrr' | 'usgs';
type Digest = { text: string; model: string; cached: boolean; at: string; filter: string };

const SOURCES: { id: LiteratureSource; label: string; endpoint: string; color: string; description: string }[] = [
  { id: 'eartharxiv', label: 'EarthArXiv', endpoint: '/api/hydro-data/literature/eartharxiv', color: '#0284c7', description: 'Open earth-science preprints from the last three weeks, filtered to water' },
  { id: 'hess', label: 'HESS', endpoint: '/api/hydro-data/literature/hess', color: '#059669', description: 'Hydrology and Earth System Sciences (EGU)' },
  { id: 'wrr', label: 'WRR', endpoint: '/api/hydro-data/literature/wrr', color: '#4f46e5', description: 'Water Resources Research (AGU)' },
  { id: 'usgs', label: 'USGS Pubs', endpoint: '/api/hydro-data/literature/usgs-pubs', color: '#0f766e', description: 'USGS reports, data releases and software' },
];

// Topics by keywords in the title and abstract; a paper can have several.
const TOPICS: [string, RegExp][] = [
  ['Floods', /flood|inundation|peak flow|extreme rain/i],
  ['Drought', /drought|aridity|water scarcity/i],
  ['Groundwater', /groundwater|aquifer|recharge|subsurface/i],
  ['Precipitation', /precipitation|rainfall|storm|convective/i],
  ['Snow and ice', /snow|glacier|ice sheet|ice shelf|permafrost|cryosph/i],
  ['Coasts and oceans', /coast|ocean|sea level|estuar|tide|surge|marine/i],
  ['Water quality', /water quality|nutrient|nitrate|sediment|contamina|salinity|pollut/i],
  ['Remote sensing', /satellite|remote sens|landsat|sentinel|modis|grace|swot/i],
  ['Models and ML', /machine learning|deep learning|neural|model(l)?ing|simulation|forecast/i],
];
const topicsOf = (p: Paper) => TOPICS.filter(([, re]) => re.test(`${p.title} ${p.summary}`)).map(([t]) => t);

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

export default function NewsDashboard() {
  const [activeSource, setActiveSource] = useState<LiteratureSource>('eartharxiv');
  const [papers, setPapers] = useState<Paper[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetched, setFetched] = useState(false);
  const [savedAt, setSavedAt] = useState<{ at: string; stale: string | boolean } | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [digest, setDigest] = useState<Digest | null>(null);
  const [digesting, setDigesting] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);

  const cfg = SOURCES.find((s) => s.id === activeSource)!;

  const fetchPapers = useCallback(async (sourceId: LiteratureSource, refresh = false) => {
    const config = SOURCES.find((s) => s.id === sourceId);
    if (!config) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedFetch(refresh ? `${config.endpoint}?refresh=1` : config.endpoint);
      if (!res.ok) {
        let body: { error?: string } = {};
        try { body = await res.json(); } catch { /* not JSON */ }
        throw new Error(body.error || `Server returned ${res.status}`);
      }
      const data = await res.json();
      setPapers(data.papers || []);
      setSavedAt(data.savedAt ? { at: data.savedAt, stale: data.stale || false } : null);
      setFetched(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSourceChange = (id: LiteratureSource) => {
    setActiveSource(id);
    setPapers([]);
    setFetched(false);
    setSavedAt(null);
    setError(null);
    setTopic(null);
    setQuery('');
  };

  useEffect(() => {
    fetchPapers(activeSource);
  }, [activeSource, fetchPapers]);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of papers) for (const t of topicsOf(p)) c.set(t, (c.get(t) || 0) + 1);
    return TOPICS.map(([t]) => [t, c.get(t) || 0] as const).filter(([, n]) => n > 0);
  }, [papers]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return papers.filter((p) => (!topic || topicsOf(p).includes(topic))
      && (!q || `${p.title} ${p.summary} ${p.authors.join(' ')}`.toLowerCase().includes(q)));
  }, [papers, topic, query]);

  const filterLabel = [topic, query.trim() && `"${query.trim()}"`].filter(Boolean).join(' · ');

  const summarize = useCallback(async (list: Paper[]) => {
    if (!list.length) return;
    setDigesting(true);
    setDigestError(null);
    try {
      const r = await authenticatedFetch('/api/hydro-data/literature/digest', {
        method: 'POST',
        body: JSON.stringify({ source: activeSource, filter: filterLabel, papers: list.map((p) => ({ title: p.title, summary: p.summary })) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `Server returned ${r.status}`);
      setDigest({ ...d, filter: filterLabel });
    } catch (e) {
      setDigestError((e as Error).message);
    } finally {
      setDigesting(false);
    }
  }, [activeSource, filterLabel]);

  // A source's full list is summarized once when it loads (cached on the server);
  // a filtered view is summarized on request.
  useEffect(() => {
    setDigest(null);
    setDigestError(null);
    if (fetched && papers.length) summarize(papers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetched, papers]);

  const chip = (on: boolean) => `rounded-sm border px-2 py-0.5 text-[12px] ${on ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground'}`;

  return (
    <div className="hc-flat flex h-full flex-col bg-background text-foreground">
      <div className="shrink-0 border-b border-border px-6 pb-2.5 pt-3">
        <div className="hc-caps flex flex-wrap items-baseline gap-5 text-[13px]">
          {SOURCES.map((src) => (
            <button key={src.id} onClick={() => handleSourceChange(src.id)} aria-current={activeSource === src.id ? 'page' : undefined}
              className="hc-link flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: src.color }} />{src.label}
            </button>
          ))}
          <button onClick={() => fetchPapers(activeSource, true)} disabled={loading} className="hc-link ml-auto flex items-center gap-1.5">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {loading ? 'Fetching' : 'Refresh'}
          </button>
        </div>
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">
          {cfg.description}.
          {savedAt && <> Fetched {new Date(savedAt.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.</>}
          {savedAt?.stale && <span className="text-amber-700 dark:text-amber-300"> The source could not be reached, so this is the saved list.</span>}
        </p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-4">
          {papers.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <button className={chip(!topic)} onClick={() => setTopic(null)}>All {papers.length}</button>
              {counts.map(([t, n]) => (
                <button key={t} className={chip(topic === t)} onClick={() => setTopic(topic === t ? null : t)}>{t} {n}</button>
              ))}
              <label className="ml-auto flex items-center gap-1.5 rounded-sm border border-border px-2 py-0.5 text-[12px]">
                <Search className="h-3.5 w-3.5 text-muted-foreground" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, abstracts, authors" className="w-52 bg-transparent outline-none placeholder:text-muted-foreground" />
              </label>
            </div>
          )}

          {error && (
            <div className="border-l-2 border-destructive py-1 pl-3 text-sm">
              <div className="font-medium text-foreground">Could not fetch papers</div>
              <div className="text-muted-foreground">{error}</div>
              <button onClick={() => fetchPapers(activeSource, true)} className="mt-1 text-primary hover:underline">Try again</button>
            </div>
          )}

          {loading && (
            <div className="space-y-5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="animate-pulse space-y-2 border-b border-border pb-5">
                  <div className="h-4 w-3/4 bg-muted" />
                  <div className="h-3 w-full bg-muted/70" />
                  <div className="h-3 w-2/3 bg-muted/70" />
                </div>
              ))}
            </div>
          )}

          {!loading && fetched && !shown.length && !error && (
            <p className="text-sm text-muted-foreground">{papers.length ? 'No paper matches these filters.' : 'No recent papers from this source.'}</p>
          )}

          {!loading && (
            <ol className="space-y-3">
              {shown.map((paper, i) => (
                <li key={paper.id} className="border-l-[3px] bg-muted/20 py-3 pl-4 pr-3" style={{ borderLeftColor: cfg.color }}>
                  <a href={paper.link} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-2">
                    <span className="mt-0.5 w-6 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">{i + 1}</span>
                    <h3 className="flex-1 text-[15px] font-semibold leading-snug text-foreground group-hover:text-primary">{paper.title}</h3>
                    <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </a>
                  <div className="ml-8 mt-1 flex flex-wrap items-baseline gap-x-2 text-[12px] text-muted-foreground">
                    {paper.authors.length > 0 && <span>{paper.authors.slice(0, 3).join(', ')}{paper.authors.length > 3 ? ' et al.' : ''}</span>}
                    {paper.journal && <span className="hc-caps text-[11px] font-semibold" style={{ color: cfg.color }}>{paper.journal}</span>}
                    {paper.published && <span>{formatDate(paper.published)}</span>}
                    {topicsOf(paper).map((t) => <span key={t} className="rounded-sm bg-muted px-1.5 text-[11px]">{t}</span>)}
                  </div>
                  {paper.summary && <p className="ml-8 mt-2 line-clamp-3 text-[13px] leading-relaxed text-foreground/80">{paper.summary}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>

        <aside className="w-full shrink-0 overflow-y-auto border-l border-border px-5 py-4 lg:w-[22rem]">
          <div className="hc-caps mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
            <Sparkles className="h-3.5 w-3.5" style={{ color: cfg.color }} />What's new
          </div>
          <p className="mb-3 text-[11.5px] text-muted-foreground">
            {cfg.label}{filterLabel ? `, ${filterLabel}` : ''}: {shown.length} paper{shown.length === 1 ? '' : 's'}. Numbers refer to the list.
          </p>
          {digesting && <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Summarizing…</p>}
          {digestError && <p className="text-[13px] text-muted-foreground">{digestError}</p>}
          {digest && !digesting && (
            <>
              {digest.filter !== filterLabel && <p className="mb-2 text-[11.5px] text-amber-700 dark:text-amber-300">This summary covers {digest.filter || 'all papers'}; its numbers refer to that list.</p>}
              <article className="prose prose-sm max-w-none text-[13px] dark:prose-invert prose-li:my-0.5 prose-ul:my-1 prose-p:my-1.5">
                <ReactMarkdown>{digest.text}</ReactMarkdown>
              </article>
              <p className="mt-3 text-[11px] text-muted-foreground">
                By {digest.model}{digest.cached ? ', saved earlier' : ''} · {formatDate(digest.at)}. Read the papers before citing them.
              </p>
            </>
          )}
          {(topic || query.trim()) && shown.length > 0 && !digesting && (
            <button onClick={() => summarize(shown)} className="mt-3 flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1 text-[12px] hover:border-foreground">
              <Sparkles className="h-3.5 w-3.5" />Summarize these {shown.length}
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
