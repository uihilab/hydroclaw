import React, { useState, useCallback, useEffect } from 'react';
import { ExternalLink, BookOpen, Loader2, RefreshCw, AlertCircle } from 'lucide-react';
import { authenticatedFetch } from '../../../utils/api.js';

/* --- Types --- */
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

interface SourceConfig {
  id: LiteratureSource;
  label: string;
  journal: string;
  endpoint: string;
  color: string;
  description: string;
}

/* --- Source definitions --- */
const SOURCES: SourceConfig[] = [
  {
    id: 'eartharxiv',
    label: 'EarthArXiv',
    journal: 'EarthArXiv Preprints',
    endpoint: '/api/hydro-data/literature/eartharxiv',
    color: '#0284c7', // sky-600
    description: 'Open-access earth science preprints — hydrology subject filter',
  },
  {
    id: 'hess',
    label: 'HESS',
    journal: 'Hydrology and Earth System Sciences',
    endpoint: '/api/hydro-data/literature/hess',
    color: '#059669', // emerald-600
    description: 'EGU journal — leading peer-reviewed hydrology research',
  },
  {
    id: 'wrr',
    label: 'WRR',
    journal: 'Water Resources Research',
    endpoint: '/api/hydro-data/literature/wrr',
    color: '#4f46e5', // indigo-600
    description: 'AGU journal — original research in the natural and social sciences of water',
  },
  {
    id: 'usgs',
    label: 'USGS Pubs',
    journal: 'USGS Publications Warehouse',
    endpoint: '/api/hydro-data/literature/usgs-pubs',
    color: '#0f766e', // teal-700
    description: 'Official US Geological Survey reports, data releases, and software',
  },
];

const DATA_PLATFORMS = [
  { name: 'USGS NWIS', url: 'https://waterdata.usgs.gov/nwis', category: 'Streamflow & Groundwater', description: 'National Water Information System providing real-time and historical water data.' },
  { name: 'NOAA CDO', url: 'https://www.ncdc.noaa.gov/cdo-web/', category: 'Climatological', description: 'Climate Data Online provides global historical weather and climate data.' },
  { name: 'CHIRPS', url: 'https://www.chc.ucsb.edu/data/chirps', category: 'Precipitation', description: 'Climate Hazards Group InfraRed Precipitation with Station data (30+ years).' },
  { name: 'PRISM', url: 'https://prism.oregonstate.edu/', category: 'Climate Grids', description: 'Spatial climate datasets for the conterminous United States.' },
  { name: 'CUAHSI HydroShare', url: 'https://www.hydroshare.org/', category: 'Data Sharing', description: 'Collaborative environment for sharing hydrological data and models.' },
  { name: 'SMAP', url: 'https://smap.jpl.nasa.gov/', category: 'Soil Moisture', description: 'Soil Moisture Active Passive satellite data from NASA.' }
];

const CATEGORY_COLORS: Record<string, string> = {
  'Streamflow & Groundwater': 'bg-blue-100 text-blue-700 border-blue-200',
  'Climatological': 'bg-orange-100 text-orange-700 border-orange-200',
  'Precipitation': 'bg-cyan-100 text-cyan-700 border-cyan-200',
  'Climate Grids': 'bg-emerald-100 text-emerald-700 border-emerald-200',
  'Data Sharing': 'bg-indigo-100 text-indigo-700 border-indigo-200',
  'Soil Moisture': 'bg-amber-100 text-amber-700 border-amber-200',
};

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

  const cfg = SOURCES.find((s) => s.id === activeSource)!;

  const fetchPapers = useCallback(async (sourceId: LiteratureSource) => {
    const config = SOURCES.find((s) => s.id === sourceId);
    if (!config) return;

    setLoading(true);
    setError(null);

    try {
      const res = await authenticatedFetch(config.endpoint);
      if (!res.ok) {
        let body: any = {};
        try { body = await res.json(); } catch (e) {}
        throw new Error(body.error || `Server returned ${res.status}`);
      }
      const data = await res.json();
      setPapers(data.papers || []);
      setFetched(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSourceChange = (id: LiteratureSource) => {
    setActiveSource(id);
    setPapers([]);
    setFetched(false);
    setError(null);
  };

  useEffect(() => {
    fetchPapers(activeSource);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSource]);

  return (
    <div className="h-full flex flex-col bg-slate-50 font-sans text-slate-900">

      {/* Header */}
      <div className="shrink-0 px-6 py-5 bg-white border-b border-slate-200 shadow-sm relative z-10">
        <h1 className="text-2xl font-bold tracking-tight text-slate-800">Hydro Literature</h1>
        <p className="text-sm text-slate-500 mt-1">
          Peer-reviewed publications from HESS, WRR, EarthArXiv, and USGS &mdash; fetched server-side
        </p>

        {/* Source tabs */}
        <div className="flex gap-3 mt-5 flex-wrap">
          {SOURCES.map((src) => (
            <button
              key={src.id}
              onClick={() => handleSourceChange(src.id)}
              className="px-4 py-2 rounded-full text-sm font-semibold transition-all border shadow-sm"
              style={
                activeSource === src.id
                  ? { background: src.color + '10', borderColor: src.color, color: src.color }
                  : { background: '#ffffff', borderColor: '#e2e8f0', color: '#64748b' }
              }
            >
              {src.label}
            </button>
          ))}
          <button
            onClick={() => fetchPapers(activeSource)}
            disabled={loading}
            className="ml-auto px-4 py-2 rounded-full text-sm font-semibold flex items-center gap-2 transition-all bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 shadow-sm"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {loading ? 'Fetching...' : 'Fetch Latest'}
          </button>
        </div>

        <p className="text-xs font-medium text-slate-500 mt-3">{cfg.description}</p>
      </div>

      {/* Main content: papers + platforms */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-slate-50/50">

        {/* Left: papers */}
        <div className="flex-1 min-w-0 overflow-y-auto p-6 space-y-4">
          {!fetched && !loading && !error && (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400">
              <BookOpen className="w-12 h-12 mb-4 opacity-50 text-sky-300" />
              <p className="text-base font-medium">Select a journal and click <span className="text-sky-600">Fetch Latest</span></p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200">
              <AlertCircle className="w-5 h-5 text-red-500 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-bold text-red-700">Could not fetch papers</div>
                <div className="text-sm text-red-600 mt-1">{error}</div>
                <button onClick={() => fetchPapers(activeSource)} className="text-sm font-bold text-red-700 underline mt-2 hover:text-red-800">Retry Connection</button>
              </div>
            </div>
          )}

          {loading && (
            <div className="space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="animate-pulse rounded-2xl p-5 bg-white border border-slate-100 shadow-sm">
                  <div className="h-4 rounded-full w-3/4 mb-4 bg-slate-200" />
                  <div className="h-3 rounded-full w-full mb-2 bg-slate-100" />
                  <div className="h-3 rounded-full w-2/3 bg-slate-100" />
                </div>
              ))}
            </div>
          )}

          {!loading && papers.map((paper) => (
            <div
              key={paper.id}
              className="rounded-2xl p-5 bg-white shadow-sm hover:shadow-md transition-shadow border border-slate-200 relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 bottom-0 w-1.5" style={{ backgroundColor: cfg.color }}></div>
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-base font-bold text-slate-800 leading-snug flex-1">
                  {paper.title}
                </h3>
                <a
                  href={paper.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 p-1.5 rounded-lg hover:bg-slate-100 transition-colors border border-slate-200 bg-slate-50"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-4 h-4 text-slate-600" />
                </a>
              </div>

              {paper.summary && (
                <p className="text-sm text-slate-600 mt-3 leading-relaxed line-clamp-4">{paper.summary}</p>
              )}

              <div className="flex items-center gap-3 mt-4 flex-wrap">
                {paper.authors.length > 0 && (
                  <span className="text-xs font-medium text-slate-500">
                    {paper.authors.slice(0, 3).join(', ')}{paper.authors.length > 3 ? ' et al.' : ''}
                  </span>
                )}
                <span
                  className="text-xs font-bold px-3 py-1 rounded-full"
                  style={{ background: cfg.color + '15', color: cfg.color }}
                >
                  {paper.journal || paper.source}
                </span>
                {paper.published && (
                  <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                    &bull; {formatDate(paper.published)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Right: data platforms directory */}
        <div className="w-full lg:w-80 shrink-0 overflow-y-auto bg-white border-l border-slate-200 z-0">
          <div className="px-5 py-4 text-xs font-bold text-slate-500 uppercase tracking-widest bg-slate-50 border-b border-slate-100">
            Data Platforms Directory
          </div>
          <div className="p-4 space-y-4">
            {DATA_PLATFORMS.map((p, i) => (
              <div key={i} className="p-4 rounded-xl bg-white border border-slate-100 shadow-sm hover:shadow transition-shadow">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-sm font-bold text-slate-800 leading-tight">{p.name}</span>
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 p-1 rounded-md hover:bg-slate-100 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </a>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed mb-3">{p.description}</p>
                <span className={`inline-block text-[10px] font-bold px-2 py-1 rounded-md border ${CATEGORY_COLORS[p.category] ?? 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                  {p.category}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
