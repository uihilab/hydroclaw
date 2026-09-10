import React, { useState, useEffect, useRef, useCallback } from 'react';
import { authenticatedFetch } from '../../../utils/api.js';
import { saveToCache, loadFromCache } from '../../../utils/indexedDB';
import { HydroMap } from './HydroMap';
import { HydroSignalFeed } from './HydroSignalFeed';
import { IntelligencePanel } from './IntelligencePanel';
import { MonitorChat } from './MonitorChat';
import { MonitorDetailPanel } from './MonitorDetailPanel';

/** Cached state for a single vertical tab — keyed by `vertical|sourceId` */
interface VerticalState {
  geoJSON: any;
  pointData: any[];
  signals: any[];
  rasterUrl: string | undefined;
  errorBanner: { message: string; dismissible: boolean } | null;
  lastUpdated: string;
  activeDroughtAlerts: number;
  status: string;
  dataVintage: string;
}

const VERTICALS = [
  {
    id: 'global-hazards',
    label: 'Global Flood & Hazards',
    icon: 'GH',
    source: 'GDACS · UNDRR',
    description: 'Real-time disaster alerts from the Global Disaster Alert and Coordination System. Covers floods, cyclones, earthquakes, volcanoes and droughts worldwide.',
    detail: 'Updated every 6 hours · Click any marker for event details · Color = severity (Red / Orange / Green)',
  },
  {
    id: 'climatological',
    label: 'Global Climate Fields',
    icon: 'GC',
    source: 'NOAA GFS · ERA5 · CHIRPS',
    description: 'Gridded atmospheric and climate fields rendered in-browser via WASM. Switch between precipitation, temperature, ET, and soil moisture without any backend processing.',
    detail: '0.25° resolution · GRIB2/NetCDF rendered via sciwrid · Drop any NetCDF/GeoTIFF file to overlay',
  },
  {
    id: 'surface',
    label: 'Surface Water',
    icon: 'SW',
    source: 'USGS · ECCC',
    description: 'Real-time discharge from USGS (United States) and Environment and Climate Change Canada (Canada) stream gauges, dynamically discovered — not a fixed sample. Percentile-ranked against each site\'s own recent record.',
    detail: 'Color = flow percentile · Updated every 15 min · US + Canada, set a Region of Interest to focus',
  },
  {
    id: 'drought',
    label: 'US Drought Monitor',
    icon: 'DM',
    source: 'NOAA CPC · ESRI · NDMC',
    description: 'Official US Drought Monitor polygons from the National Drought Mitigation Center. Covers D0 (Abnormally Dry) through D4 (Exceptional Drought).',
    detail: 'Updated weekly (Tuesday) · Combines streamflow, soil moisture, SPI & PDSI · Covers contiguous US',
  },
  {
    id: 'groundwater',
    label: 'US Groundwater',
    icon: 'GW',
    source: 'USGS NWIS',
    description: 'Groundwater well levels from the USGS National Water Information System, dynamically discovered nationwide (not a fixed sample). Each well\'s latest reading is ranked against its own 90-day record.',
    detail: 'Updated daily · Color = percentile vs. own 90-day record · Nationwide, dynamically discovered',
  },
  {
    id: 'wildfire',
    label: 'Active Wildfires',
    icon: 'WF',
    source: 'NASA FIRMS + EONET',
    description: 'Global active-fire detections: NASA FIRMS (VIIRS thermal anomalies, needs a free server-side API key) plus NASA EONET wildfire events (no key needed, always on). Relevant for post-fire runoff and debris-flow risk.',
    detail: 'Updated every ~3-4 hours (FIRMS) / continuously (EONET) · Worldwide coverage',
  },
  {
    id: 'snow',
    label: 'Snowpack (SNOTEL)',
    icon: 'SN',
    source: 'NRCS SNOTEL',
    description: 'Snow water equivalent and snow depth from the USDA NRCS SNOTEL network, dynamically discovered across every state the network actually covers.',
    detail: 'Updated daily · SWE (in) and snow depth per station · Mountain-west & Alaska — SNOTEL\'s real footprint, no stations elsewhere',
  },
];

const tabActiveStyle: React.CSSProperties = {
  flex: '1',
  textAlign: 'center',
  padding: '16px 8px',
  fontSize: '14px',
  fontWeight: '600',
  color: '#0369a1',
  borderBottom: '3px solid #0284c7',
  background: 'rgba(2, 132, 199, 0.05)',
  transition: 'all 0.2s ease',
  cursor: 'pointer',
};

const tabInactiveStyle: React.CSSProperties = {
  flex: '1',
  textAlign: 'center',
  padding: '16px 8px',
  fontSize: '14px',
  fontWeight: '500',
  color: '#64748b',
  borderBottom: '3px solid transparent',
  transition: 'all 0.2s ease',
  cursor: 'pointer',
};

// 16 major USGS stream gauge sites distributed across the US
const SURFACE_SITES = '01646500,09380000,08030500,14128895,07374000,06719505,05420500,02361000,01413500,12301933,03611500,06354000,09510200,08104900,06452000,01589300';
// USGS groundwater monitoring sites — verified live (real recent depth-to-water
// readings via parameterCd 72019 on the IV service), distributed across aquifer regions
const GROUNDWATER_SITES = '272310098160200,312039110080101,323527117050001,360349115100001,374012105410401,421813115555801,450524112380701,461935118081501,373735113393801,430055121401501';
// USGS vadose zone / shallow soil moisture monitoring sites
const SUBSURFACE_SITES = '385831104185301,384234104114101,330018109381801,375721107433601,370818108024201,410502114374201,460538110595701,432019112301401,345124111392701,361538112084701,382107104335001,363540117304501';
// NRCS SNOTEL station triplets (stationId:stateCode:networkCode), verified active — spans Rockies, Sierra Nevada, Cascades
const SNOTEL_SITES = '303:CO:SNTL,322:CO:SNTL,327:CO:SNTL,330:UT:SNTL,907:UT:SNTL,312:ID:SNTL,315:MT:SNTL,1000:OR:SNTL,302:OR:SNTL,308:AZ:SNTL';
// Global wildfire coverage — FIRMS accepts the literal string 'world' (not a bbox)
const WILDFIRE_BBOX = 'world';

// Verticals whose data now comes from the continuous server-side poller (see
// server/pollers/) over SSE instead of a fetch on tab-switch. climatological
// (and legacy subsurface) stay on the old on-demand raster path — see fetchVerticalData.
const POLLED_VERTICALS = new Set(['global-hazards', 'surface', 'groundwater', 'drought', 'wildfire', 'snow']);

export const HydroMonitor = () => {
  const [activeVertical, setActiveVertical] = useState('global-hazards');
  const [hoveredTab, setHoveredTab] = useState<string | null>(null);

  const [sources, setSources] = useState<any[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('GFS');
  const [sourcesCount, setSourcesCount] = useState(0);
  const [activeDroughtAlerts, setActiveDroughtAlerts] = useState(0);
  const [status, setStatus] = useState('Offline');
  const [lastUpdated, setLastUpdated] = useState('--:--:--');

  const [geoJSON, setGeoJSON] = useState<any>(null);
  const [pointData, setPointData] = useState<any[]>([]);
  const [signals, setSignals] = useState<any[]>([]);
  const [rasterUrl, setRasterUrl] = useState<string | undefined>(undefined);

  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{ message: string; dismissible: boolean } | null>(null);

  const [selectedBbox, setSelectedBbox] = useState<[number,number,number,number] | null>(null);
  const [pendingBbox, setPendingBbox] = useState<[number,number,number,number] | null>(null);
  const [sidePanelMode, setSidePanelMode] = useState<'signals' | 'intelligence' | 'chat' | 'detail'>('signals');
  const [selectedPoint, setSelectedPoint] = useState<any>(null);
  const [globalBrief, setGlobalBrief] = useState<any>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [dataVintage, setDataVintage] = useState<string>('');

  useEffect(() => {
    authenticatedFetch('/api/hydro-intelligence/global-brief')
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setGlobalBrief(data); })
      .catch(() => {});
    authenticatedFetch('/api/projects')
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.projects) setProjects(data.projects); })
      .catch(() => {});
  }, []);

  const handleBboxDraw = useCallback((bbox: [number,number,number,number]) => {
    setPendingBbox(bbox);
  }, []);

  const handleAnalyzeRegion = useCallback(() => {
    if (!pendingBbox) return;
    setSelectedBbox(pendingBbox);
    setSidePanelMode('intelligence');
  }, [pendingBbox]);

  const handleClearRegion = useCallback(() => {
    setSelectedBbox(null);
    setPendingBbox(null);
    setSidePanelMode('signals');
  }, []);

  const handlePointSelect = useCallback((point: any) => {
    setSelectedPoint(point);
    setSidePanelMode('detail');
  }, []);

  /**
   * Region of Interest — narrows the polled Surface/Groundwater/Snow markers
   * to wherever the user actually cares about, instead of always all of North
   * America. Persisted so it survives a reload; reuses the same bbox-draw
   * interaction as "Select Region"/"Analyze Region" via a "Set as my region"
   * action rather than a separate drawing tool.
   */
  const [roiBbox, setRoiBboxState] = useState<[number, number, number, number] | null>(() => {
    try {
      const raw = localStorage.getItem('hydroclaw_roi_bbox');
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  const setRoiBbox = useCallback((bbox: [number, number, number, number] | null) => {
    setRoiBboxState(bbox);
    try {
      if (bbox) localStorage.setItem('hydroclaw_roi_bbox', JSON.stringify(bbox));
      else localStorage.removeItem('hydroclaw_roi_bbox');
    } catch {}
  }, []);
  const handleSetRoi = useCallback(() => {
    if (!pendingBbox) return;
    setRoiBbox(pendingBbox);
    setPendingBbox(null);
  }, [pendingBbox, setRoiBbox]);

  /**
   * In-memory vertical cache — survives tab switches within the same session.
   * Key: `${vertical}|${sourceId}`. Cleared per-key on explicit Refresh.
   */
  const verticalCache = useRef<Map<string, VerticalState>>(new Map());

  /** Latest snapshot per polled vertical, kept warm by the SSE stream regardless of which tab is active. */
  const pollerCache = useRef<Map<string, VerticalState>>(new Map());
  const activeVerticalRef = useRef(activeVertical);
  useEffect(() => { activeVerticalRef.current = activeVertical; }, [activeVertical]);

  /** Apply a fully resolved VerticalState to all display atoms at once. */
  const applyState = useCallback((s: VerticalState) => {
    setGeoJSON(s.geoJSON);
    setPointData(s.pointData);
    setSignals(s.signals);
    setRasterUrl(s.rasterUrl);
    setErrorBanner(s.errorBanner);
    setLastUpdated(s.lastUpdated);
    setActiveDroughtAlerts(s.activeDroughtAlerts);
    setStatus(s.status);
    setDataVintage(s.dataVintage);
  }, []);

  /**
   * Continuous polling — opened once, kept alive across tab switches.
   * server/pollers/ runs a dedicated worker_thread per polled vertical and
   * pushes fresh data here the moment it's fetched; switching tabs just reads
   * from pollerCache below instead of firing a new network request.
   */
  useEffect(() => {
    // A changed Region of Interest gets its own scoped poller server-side —
    // drop anything cached under the previous scope so a tab switch can't
    // briefly show stale-region data before the new snapshot arrives.
    pollerCache.current.clear();
    const token = localStorage.getItem('auth-token') || '';
    const bboxParam = roiBbox ? `&bbox=${roiBbox.join(',')}` : '';
    const es = new EventSource(`/api/hydro-monitor/stream?token=${encodeURIComponent(token)}${bboxParam}`);

    es.onmessage = (evt) => {
      if (!evt.data || evt.data.startsWith(':')) return; // heartbeat/comment lines
      let payload: any;
      try { payload = JSON.parse(evt.data); } catch { return; }
      if (!payload?.vertical) return;

      const prev = pollerCache.current.get(payload.vertical);
      const next: VerticalState = payload.error
        ? {
            geoJSON: prev?.geoJSON ?? null,
            pointData: prev?.pointData ?? [],
            signals: prev?.signals ?? [],
            rasterUrl: undefined,
            errorBanner: { message: `Error loading ${payload.vertical} data: ${payload.error}`, dismissible: true },
            lastUpdated: prev?.lastUpdated ?? '--:--:--',
            activeDroughtAlerts: prev?.activeDroughtAlerts ?? 0,
            status: 'Offline',
            dataVintage: '',
          }
        : {
            geoJSON: payload.geoJSON ?? null,
            pointData: payload.pointData ?? [],
            signals: payload.signals ?? [],
            rasterUrl: undefined,
            errorBanner: null,
            lastUpdated: payload.fetchedAt ? new Date(payload.fetchedAt).toLocaleTimeString() : new Date().toLocaleTimeString(),
            activeDroughtAlerts: payload.activeDroughtAlerts ?? 0,
            status: 'Live',
            dataVintage: '',
          };

      pollerCache.current.set(payload.vertical, next);
      if (activeVerticalRef.current === payload.vertical) {
        applyState(next);
        setLoading(false);
      }
    };

    return () => es.close();
  }, [applyState, roiBbox]);

  const fetchSources = async () => {
    try {
      const res = await authenticatedFetch('/api/hydro-data/sources');
      if (res.ok) {
        const data = await res.json();
        setSources(data || []);
        setSourcesCount(data.length || 0);
      }
    } catch (e) {
      console.error('Failed to fetch sources', e);
    }
  };

  /**
   * Load data for the given vertical.
   * @param vertical  Which tab to load.
   * @param force     Bypass in-memory AND IndexedDB cache (used by Refresh button).
   */
  const fetchVerticalData = useCallback(async (vertical: string, force = false) => {
    const memKey = `${vertical}|${selectedSourceId}`;

    // 1. In-memory hit — instant, no spinner, no network.
    if (!force && verticalCache.current.has(memKey)) {
      applyState(verticalCache.current.get(memKey)!);
      return;
    }

    setLoading(true);
    setErrorBanner(null);

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateStr = yesterday.toISOString().slice(0, 10).replace(/-/g, '');
    const today = new Date().toISOString().slice(0, 10);

    // -------------------------------------------------------------------------
    // RASTER verticals: Climatological (done after raster setup) and Subsurface
    // -------------------------------------------------------------------------
    if (vertical === 'climatological' || vertical === 'subsurface') {
      let rasterUrlToUse = '';
      let title = '';
      let desc = '';

      if (selectedSourceId === 'GFS') {
        // Server-side cached (server/data/raster-cache/) so every browser/device
        // doesn't independently re-download the same ~500MB file from NOAA S3.
        rasterUrlToUse = `/api/hydro-data/gfs-raster?cycle=${dateStr}`;
        title = vertical === 'climatological'
          ? `NCEP GFS Atmospheric Variables (${dateStr})`
          : `NCEP GFS Land-Surface Variables (${dateStr})`;
        desc = vertical === 'climatological'
          ? 'Switch variable: Total Precipitation (tp), 2m Temperature (TMP), Relative Humidity, Wind speed.'
          : 'Switch variable: Soil Moisture (SOILW), Soil Temperature (TSOIL), Latent Heat Flux (LHTFL), Evaporative fraction.';
      } else if (selectedSourceId === 'STAGE4') {
        rasterUrlToUse = `https://hydroinformatics.tulane.edu/lab/cors/https://nomads.ncep.noaa.gov/pub/data/nccf/com/pcpanl/prod/pcpanl.${dateStr}/st4_conus.${dateStr}12.24h.grb2`;
        title = 'NCEP Stage IV 24h Accumulated Precipitation (CONUS)';
        desc = 'Polar Stereographic HRAP grid — extractGrid reprojects to WGS84 on the fly.';
      } else if (selectedSourceId === 'ERA5') {
        try {
          const statusRes = await authenticatedFetch('/api/hydro-data/era5-raster/status');
          const statusData = statusRes.ok ? await statusRes.json() : null;
          if (statusData?.status === 'ready') {
            rasterUrlToUse = '/api/hydro-data/era5-raster';
            title = `ERA5 Reanalysis (${statusData.date || dateStr})`;
            desc = 'Copernicus Climate Data Store — total precipitation & 2m temperature, North America extent.';
          } else if (statusData?.status === 'processing') {
            rasterUrlToUse = 'error:processing';
            title = 'ERA5 Reanalysis';
            desc = 'Preparing ERA5 grid from Copernicus CDS — this can take several minutes. Retrying automatically.';
            setTimeout(() => fetchVerticalData('climatological', true), 20000);
          } else if (statusData?.status === 'not_configured') {
            rasterUrlToUse = 'error:auth';
            title = 'ERA5 Reanalysis';
            desc = 'CDS_API_KEY is not configured on this server. Ask your HydroClaw administrator to set it.';
          } else {
            // Idle — kick off a new CDS request, then poll.
            await authenticatedFetch('/api/hydro-data/era5-raster/request', { method: 'POST' });
            rasterUrlToUse = 'error:processing';
            title = 'ERA5 Reanalysis';
            desc = 'Requesting ERA5 grid from Copernicus CDS — this can take several minutes. Retrying automatically.';
            setTimeout(() => fetchVerticalData('climatological', true), 20000);
          }
        } catch (e: any) {
          rasterUrlToUse = 'error:auth';
          title = 'ERA5 Reanalysis';
          desc = `Could not reach the ERA5 status endpoint: ${e.message}`;
        }
      } else if (selectedSourceId === 'CHIRPS') {
        const chirpsYear = new Date().getFullYear();
        // Same server-side cache pattern as GFS above.
        rasterUrlToUse = `/api/hydro-data/chirps-raster?year=${chirpsYear}`;
        title = `CHIRPS v2.0 Monthly Precipitation (${chirpsYear})`;
        desc = 'UCSB Climate Hazards Center — global monthly precipitation, 0.05° resolution, no credentials required.';
      } else {
        rasterUrlToUse = `/api/hydro-data/gfs-raster?cycle=${dateStr}`;
        title = selectedSourceId;
        desc = 'Streaming from GFS default.';
      }

      if (vertical === 'climatological') {
        const hasError = rasterUrlToUse.startsWith('error:');
        const resolvedRaster = hasError ? undefined : rasterUrlToUse;
        const resolvedError = hasError ? { message: `${title}: ${desc}`, dismissible: true } : null;
        const vintage = selectedSourceId === 'GFS' || selectedSourceId === 'STAGE4'
          ? `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}`
          : '';
        const resolved: VerticalState = {
          geoJSON: null,
          pointData: [],
          signals: [{
            id: 'sig-raster-clim',
            vertical: 'climatological',
            severity: hasError ? 'warning' : 'none',
            title,
            description: desc,
            timestamp: new Date().toISOString(),
          }],
          rasterUrl: resolvedRaster,
          errorBanner: resolvedError,
          lastUpdated: new Date().toLocaleTimeString(),
          activeDroughtAlerts: 0,
          status: 'Live',
          dataVintage: vintage,
        };
        verticalCache.current.set(memKey, resolved);
        applyState(resolved);
        setLoading(false);
        return;
      }

      // Subsurface: apply raster portion now; then fall through to USGS fetch below
      if (rasterUrlToUse.startsWith('error:')) {
        setErrorBanner({ message: `${title}: ${desc}`, dismissible: true });
        setRasterUrl(undefined);
      } else {
        setRasterUrl(rasterUrlToUse);
      }
    }

    // -------------------------------------------------------------------------
    // VECTOR / API verticals (drought, surface, groundwater, subsurface USGS)
    // -------------------------------------------------------------------------
    const urls: string[] = [];
    if (vertical === 'drought') {
      urls.push('/api/hydro-data/drought-monitor?region=US');
    } else if (vertical === 'global-hazards') {
      // Three live trackers merged into one vertical
      urls.push('/api/hydro-intelligence/gdacs');                                          // GDACS (floods/cyclones/earthquakes/volcanoes)
      urls.push('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50');        // NASA EONET (open natural events)
      urls.push('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson'); // USGS M4.5+ earthquakes past 7 days
    } else if (vertical === 'surface') {
      urls.push(`/api/hydro-data/usgs/streamflow?site=${SURFACE_SITES}&period=7d`);
    } else if (vertical === 'subsurface') {
      urls.push(`/api/hydro-data/usgs/groundwater?site=${SUBSURFACE_SITES}&period=30d`);
    } else if (vertical === 'groundwater') {
      urls.push(`/api/hydro-data/usgs/groundwater?site=${GROUNDWATER_SITES}&period=30d`);
    } else if (vertical === 'wildfire') {
      urls.push(`/api/hydro-data/firms?days=1&bbox=${WILDFIRE_BBOX}`);
    } else if (vertical === 'snow') {
      urls.push(`/api/hydro-data/snotel?stations=${SNOTEL_SITES}`);
    }

    try {
      // 2. IndexedDB hit (survives page refresh; keyed by url + calendar date)
      const dataArr = await Promise.all(urls.map(async (url) => {
        const idbKey = `api-${url}-${today}`;
        if (!force) {
          const cached = await loadFromCache(idbKey);
          if (cached) return cached.data;
        }
        const res = await authenticatedFetch(url);
        if (!res.ok) {
          // Surface the backend's own message (e.g. "FIRMS_MAP_KEY not configured
          // on this server") instead of a bare status code where one is available.
          const body = await res.json().catch(() => null);
          throw new Error(body?.error || `HTTP ${res.status} from ${url}`);
        }
        const data = await res.json();
        saveToCache(idbKey, data).catch(() => {});
        return data;
      }));

      const allSignals: any[] = [];
      const droughtLabels = [
        'D0 — Abnormally Dry', 'D1 — Moderate Drought', 'D2 — Severe Drought',
        'D3 — Extreme Drought', 'D4 — Exceptional Drought',
      ];
      let newGeoJSON: any = null;
      let newPointData: any[] = [];
      let newDroughtAlerts = 0;

      dataArr.forEach((data, index) => {
        const url = urls[index];

        if (url.includes('gdacs') || url.includes('hydro-intelligence')) {
          // GDACS GeoJSON — set the map layer + build signals
          newGeoJSON = data;
          let severeCount = 0;
          (data.features || []).forEach((f: any, i: number) => {
            const props = f.properties || {};
            const sevStr = (props.alertlevel || props.severity || '').toLowerCase();
            const alertScore = parseFloat(props.alertscore ?? props.alertScore ?? 0);
            const lat = props.lat ?? f.geometry?.coordinates?.[1];
            const lon = props.lon ?? f.geometry?.coordinates?.[0];
            // Title often contains country: "Flood in Indonesia" — extract location from it
            const titleRaw = (props.title || '').replace(/<[^>]+>/g, '').trim();
            const countryFromTitle = titleRaw.includes(' in ') ? titleRaw.split(' in ').slice(1).join(' in ').trim() : '';
            const country = props.country || props.countryname || props.Country || countryFromTitle || '';

            let severityLevel: string = 'none';
            if (sevStr === 'red' || alertScore >= 2.5) { severityLevel = 'emergency'; severeCount++; }
            else if (sevStr === 'orange' || alertScore >= 1.5) { severityLevel = 'warning'; severeCount++; }
            else if (sevStr === 'green' || alertScore >= 0.5 || sevStr) { severityLevel = 'watch'; }

            if (i < 40 || severityLevel !== 'none') {
              const evType = props.eventtype || props.eventType || props.event_type || '';
              const evTypeLabel: Record<string, string> = {
                FL: 'Flood', TC: 'Tropical Cyclone', EQ: 'Earthquake', VO: 'Volcano', DR: 'Drought', WF: 'Wildfire', TS: 'Tsunami',
              };
              const gdacsUrl = props.url || (props.eventid ? `https://gdacs.org/report.aspx?eventtype=${evType}&eventid=${props.eventid}` : '');
              allSignals.push({
                id: `sig-gdacs-${i}`,
                vertical: 'global-hazards',
                severity: severityLevel as any,
                title: titleRaw || 'GDACS Alert',
                description: (props.description || '').replace(/<[^>]+>/g, '').trim() || `${evTypeLabel[evType] || evType} event reported by GDACS.`,
                timestamp: new Date(props.pubDate || props.fromdate || Date.now()).toISOString(),
                eventType: evTypeLabel[evType] || evType || 'Hazard',
                country,
                alertScore,
                gdacsUrl: gdacsUrl || undefined,
                affectedPop: props.population ? parseInt(String(props.population)) : undefined,
                lat: lat ? parseFloat(lat) : undefined,
                lon: lon ? parseFloat(lon) : undefined,
              } as any);
            }
          });
          newDroughtAlerts = severeCount;
        }

        else if (url.includes('eonet.gsfc.nasa.gov')) {
          // NASA EONET — open natural events
          (data.events || []).slice(0, 25).forEach((ev: any, i: number) => {
            const cat = ev.categories?.[0]?.title || 'Natural Event';
            const geo = ev.geometry?.[0];
            const lat = geo?.coordinates?.[1];
            const lon = geo?.coordinates?.[0];
            const sev = ['Severe Storms', 'Volcanoes', 'Wildfires'].includes(cat) ? 'warning' : 'watch';
            allSignals.push({
              id: `sig-eonet-${i}`,
              vertical: 'global-hazards',
              severity: sev as any,
              title: ev.title || cat,
              description: `Open event tracked by NASA EONET. Category: ${cat}.`,
              timestamp: new Date(geo?.date || ev.geometry?.[0]?.date || Date.now()).toISOString(),
              eventType: cat,
              country: '',
              alertScore: sev === 'warning' ? 1.5 : 0.5,
              gdacsUrl: ev.sources?.[0]?.url || undefined,
              lat: lat ? parseFloat(lat) : undefined,
              lon: lon ? parseFloat(lon) : undefined,
            } as any);
          });
        }

        else if (url.includes('earthquake.usgs.gov')) {
          // USGS M4.5+ earthquakes
          (data.features || []).slice(0, 20).forEach((f: any, i: number) => {
            const props = f.properties || {};
            const mag = props.mag ?? 0;
            const place = props.place || 'Unknown location';
            const sev = mag >= 6.5 ? 'emergency' : mag >= 5.5 ? 'warning' : 'watch';
            const lat = f.geometry?.coordinates?.[1];
            const lon = f.geometry?.coordinates?.[0];
            const depth = f.geometry?.coordinates?.[2];
            allSignals.push({
              id: `sig-usgs-eq-${i}`,
              vertical: 'global-hazards',
              severity: sev as any,
              title: `M${mag.toFixed(1)} Earthquake — ${place}`,
              description: `Magnitude ${mag.toFixed(1)} earthquake at ${depth ? depth.toFixed(0) + ' km depth' : 'unknown depth'}. ${place}.`,
              timestamp: new Date(props.time || Date.now()).toISOString(),
              eventType: 'Earthquake',
              country: place.includes(', ') ? place.split(', ').pop() || '' : '',
              alertScore: Math.max(0, (mag - 4) / 2),
              gdacsUrl: props.url || undefined,
              lat: lat ?? undefined,
              lon: lon ?? undefined,
            } as any);
          });
        }

        else if (url.includes('drought-monitor')) {
          newGeoJSON = data;
          const severeFeat = data.features?.filter((f: any) => f.properties?.DM >= 3) || [];
          newDroughtAlerts = severeFeat.length;

          const byCategory: Record<number, any[]> = {};
          (data.features || []).forEach((f: any) => {
            const dm = f.properties?.DM ?? 0;
            if (!byCategory[dm]) byCategory[dm] = [];
            byCategory[dm].push(f);
          });

          Object.entries(byCategory)
            .sort(([a], [b]) => Number(b) - Number(a))
            .forEach(([dmStr, features]) => {
              const dm = Number(dmStr);
              const totalArea = features.reduce((sum: number, f: any) => sum + (f.properties?.Shape_Area || 0), 0);
              const states = [...new Set(
                features.map((f: any) => f.properties?.STATE || f.properties?.Name || '').filter(Boolean)
              )].slice(0, 5) as string[];
              allSignals.push({
                id: `sig-dr-cat-${dm}`,
                vertical: 'drought',
                severity: dm >= 3 ? 'warning' : dm >= 1 ? 'moderate' : 'none',
                title: droughtLabels[dm] ?? `D${dm} Drought`,
                description: `${features.length} polygon${features.length > 1 ? 's' : ''} — ${(totalArea / 1e9).toFixed(1)} M km²${states.length > 0 ? ` — Regions: ${states.join(', ')}` : ''}`,
                timestamp: new Date().toISOString(),
              });
            });
        }

        else if (url.includes('streamflow')) {
          const sites = data.data || [];
          newPointData = sites
            .filter((s: any) => s.lat && s.lon)
            .map((s: any) => {
              const latest = s.data?.[s.data.length - 1];
              return {
                lat: s.lat, lon: s.lon, name: s.siteName,
                value: latest?.value, unit: s.unit || 'ft³/s',
                severity: latest?.value > 10000 ? 'warning' : 'none',
              };
            });

          sites.forEach((site: any, i: number) => {
            const latest = site.data?.[site.data.length - 1];
            const val = latest?.value;
            const time = latest?.datetime ? new Date(latest.datetime).toLocaleString() : null;
            allSignals.push({
              id: `sig-sf-${site.site}-${i}`,
              vertical: 'surface',
              severity: val > 10000 ? 'warning' : 'none',
              title: site.siteName || `USGS ${site.site}`,
              description: val != null
                ? `${val.toLocaleString()} ${site.unit || 'ft³/s'}${time ? ` at ${time}` : ''}`
                : 'No recent reading available.',
              timestamp: new Date().toISOString(),
            });
          });
        }

        else if (url.includes('groundwater')) {
          const isSubsurface = vertical === 'subsurface';
          const sites = data.data || [];
          newPointData = sites
            .filter((s: any) => s.lat && s.lon)
            .map((s: any) => {
              const latest = s.data?.[s.data.length - 1];
              return { lat: s.lat, lon: s.lon, name: s.siteName, value: latest?.depthToWater, unit: 'ft bls' };
            });

          if (isSubsurface) {
            allSignals.push({
              id: 'sig-subsurface-raster',
              vertical: 'subsurface',
              severity: 'none',
              title: 'GFS Land-Surface Raster Active',
              description: 'Raster layer showing GFS soil moisture / ET variables. Use the variable selector on the map to switch between SOILW, TSOIL, and LHTFL.',
              timestamp: new Date().toISOString(),
            });
          }

          sites.forEach((site: any, i: number) => {
            const latest = site.data?.[site.data.length - 1];
            const depth = latest?.depthToWater;
            const date = latest?.date ? new Date(latest.date).toLocaleDateString() : null;
            allSignals.push({
              id: `sig-${isSubsurface ? 'ss' : 'gw'}-${site.site}-${i}`,
              vertical,
              severity: isSubsurface
                ? (depth != null && depth < 5 ? 'warning' : 'none')
                : (depth > 50 ? 'warning' : 'none'),
              title: site.siteName || `USGS ${isSubsurface ? 'Vadose' : 'GW'} ${site.site}`,
              description: depth != null
                ? isSubsurface
                  ? `Shallow water table: ${depth.toFixed(1)} ft below surface${date ? ` (${date})` : ''} — vadose zone / soil moisture monitoring site`
                  : `Depth to water: ${depth.toFixed(1)} ft below land surface${date ? ` (${date})` : ''}`
                : 'No recent measurement available.',
              timestamp: new Date().toISOString(),
            });
          });
        }

        else if (url.includes('/firms')) {
          const hotspots = data.data || [];
          newPointData = hotspots
            .filter((h: any) => h.lat && h.lon)
            .map((h: any) => ({
              lat: h.lat, lon: h.lon, name: h.name || 'Fire detection',
              value: h.brightness, unit: 'K',
              severity: h.confidence === 'high' || h.confidence >= 80 ? 'warning' : 'none',
            }));

          hotspots.forEach((h: any, i: number) => {
            allSignals.push({
              id: `sig-fire-${i}`,
              vertical: 'wildfire',
              severity: h.confidence === 'high' || h.confidence >= 80 ? 'warning' : 'none',
              title: `Active fire detection${h.confidence ? ` — ${h.confidence} confidence` : ''}`,
              description: `Brightness ${h.brightness ?? '—'} K · Detected ${h.acqDate || 'recently'} (${h.satellite || 'VIIRS'})`,
              timestamp: new Date().toISOString(),
            });
          });
        }

        else if (url.includes('/snotel')) {
          const stations = data.data || [];
          newPointData = stations
            .filter((s: any) => s.lat && s.lon)
            .map((s: any) => ({ lat: s.lat, lon: s.lon, name: s.name, value: s.sweIn, unit: 'in SWE' }));

          stations.forEach((s: any, i: number) => {
            allSignals.push({
              id: `sig-snotel-${i}`,
              vertical: 'snow',
              severity: 'none',
              title: s.name || `SNOTEL ${s.stationTriplet}`,
              description: s.sweIn != null
                ? `SWE: ${s.sweIn.toFixed(1)} in${s.snowDepthIn != null ? ` · Snow depth: ${s.snowDepthIn.toFixed(0)} in` : ''}`
                : 'No recent reading available.',
              timestamp: new Date().toISOString(),
            });
          });
        }
      });

      // Snapshot current rasterUrl for subsurface before writing to cache
      const currentRasterUrl = vertical === 'subsurface'
        ? (document.querySelector('[data-raster-url]') as HTMLElement | null)?.dataset?.rasterUrl ?? rasterUrl
        : undefined;

      const resolved: VerticalState = {
        geoJSON: newGeoJSON,
        pointData: newPointData,
        signals: allSignals,
        rasterUrl: vertical === 'subsurface' ? currentRasterUrl : undefined,
        errorBanner: null,
        lastUpdated: new Date().toLocaleTimeString(),
        activeDroughtAlerts: newDroughtAlerts,
        status: 'Live',
        dataVintage: '',
      };

      // Store in memory; next tab switch is instant
      verticalCache.current.set(memKey, resolved);
      applyState(resolved);

    } catch (e: any) {
      setStatus('Offline');
      // A "not configured" message is a server setup notice, not a transient
      // failure — show it plainly instead of wrapping it in "Error loading...".
      const isConfigIssue = /not configured/i.test(e.message);
      setErrorBanner({
        message: isConfigIssue ? e.message : `Error loading ${vertical} data: ${e.message}`,
        dismissible: true,
      });
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSourceId, applyState]);

  /**
   * Explicit refresh. Climatological/subsurface still own their raster fetch
   * directly (unchanged); every other (polled) vertical just nudges its
   * server-side poller worker to run a tick immediately instead of waiting.
   */
  const refreshData = useCallback(() => {
    if (activeVertical === 'climatological' || activeVertical === 'subsurface') {
      const memKey = `${activeVertical}|${selectedSourceId}`;
      verticalCache.current.delete(memKey);
      fetchVerticalData(activeVertical, true);
      return;
    }
    const bboxParam = roiBbox ? `?bbox=${roiBbox.join(',')}` : '';
    authenticatedFetch(`/api/hydro-monitor/refresh/${activeVertical}${bboxParam}`, { method: 'POST' }).catch(() => {});
  }, [activeVertical, selectedSourceId, fetchVerticalData, roiBbox]);

  useEffect(() => { fetchSources(); }, []);

  // Tab switch: climatological/subsurface still fetch their raster on demand;
  // every polled vertical just reads whatever the SSE stream already has.
  useEffect(() => {
    if (activeVertical === 'climatological' || activeVertical === 'subsurface') {
      fetchVerticalData(activeVertical);
      return;
    }
    const cached = pollerCache.current.get(activeVertical);
    if (cached) {
      applyState(cached);
    } else {
      setGeoJSON(null); setPointData([]); setSignals([]); setRasterUrl(undefined);
      setErrorBanner(null); setStatus('Connecting'); setLastUpdated('--:--:--'); setDataVintage('');
      setLoading(true);
    }
  }, [activeVertical, selectedSourceId, fetchVerticalData, applyState]);

  const activeV = VERTICALS.find(v => v.id === activeVertical)!;

  // Dynamic stat card values based on active vertical
  const statCards = (() => {
    switch (activeVertical) {
      case 'global-hazards':
        return [
          { label: 'Active Events', sub: 'GDACS worldwide', value: geoJSON?.features?.length ?? '—', color: '#f97316' },
          { label: 'High Severity', sub: 'Red / Orange alerts', value: activeDroughtAlerts > 0 ? activeDroughtAlerts : (geoJSON?.features?.filter((f: any) => (f.properties?.alertscore ?? 0) >= 1.5)?.length ?? '—'), color: '#ef4444' },
          { label: 'Event Types', sub: 'FL · TC · EQ · VO · DR', value: 'Multi', color: '#94a3b8' },
          { label: 'Feed Status', sub: 'GDACS RSS · NOAA', value: status, color: status === 'Live' ? '#10b981' : '#f43f5e' },
        ];
      case 'climatological':
        return [
          { label: 'Climate Source', sub: 'Active layer', value: selectedSourceId, color: '#818cf8' },
          { label: 'Resolution', sub: 'Spatial grid', value: selectedSourceId === 'GFS' ? '0.25°' : selectedSourceId === 'ERA5' ? '0.28°' : selectedSourceId === 'CHIRPS' ? '0.05°' : '—', color: '#94a3b8' },
          { label: 'Coverage', sub: 'Spatial domain', value: ['GFS','ERA5','CHIRPS'].includes(selectedSourceId) ? 'Global' : 'CONUS', color: '#34d399' },
          { label: 'Data Vintage', sub: selectedSourceId === 'CHIRPS' ? 'Monthly composite' : 'Forecast/analysis cycle', value: dataVintage || '—', color: '#a78bfa' },
        ];
      case 'groundwater':
        return [
          { label: 'Monitoring Wells', sub: 'USGS NWIS network (nationwide)', value: pointData.length > 0 ? pointData.length : '—', color: '#7c3aed' },
          { label: 'Critically Deep', sub: '≥ 90th pctile (90d record)', value: pointData.filter((p: any) => p.percentile >= 90).length || '—', color: '#ef4444' },
          { label: 'Below Normal', sub: '75th–90th pctile', value: pointData.filter((p: any) => p.percentile >= 75 && p.percentile < 90).length || '—', color: '#d97706' },
          { label: 'Update Frequency', sub: 'Daily readings', value: 'Daily', color: '#94a3b8' },
        ];
      case 'wildfire':
        return [
          { label: 'Tracked Fires', sub: 'FIRMS + EONET (24h)', value: pointData.length > 0 ? pointData.length : '—', color: '#ea580c' },
          { label: 'High Confidence', sub: '≥ 80% confidence', value: pointData.filter((p: any) => p.severity === 'warning').length || '—', color: '#ef4444' },
          { label: 'Detection Source', sub: 'VIIRS + NASA EONET', value: 'Multi', color: '#94a3b8' },
          { label: 'Coverage', sub: 'Spatial domain', value: 'Global', color: '#34d399' },
        ];
      case 'snow':
        return [
          { label: 'SNOTEL Stations', sub: 'NRCS network (mountain-west/AK)', value: pointData.length > 0 ? pointData.length : '—', color: '#0284c7' },
          { label: 'Reporting SWE', sub: 'Stations with data', value: pointData.filter((p: any) => p.value != null).length || '—', color: '#38bdf8' },
          { label: 'Data Provider', sub: 'Snow water equivalent', value: 'NRCS', color: '#94a3b8' },
          { label: 'Update Frequency', sub: 'Daily readings', value: 'Daily', color: '#94a3b8' },
        ];
      case 'surface':
        return [
          { label: 'Stream Gauges', sub: 'USGS + ECCC, dynamic', value: pointData.length > 0 ? pointData.length.toLocaleString() : '—', color: '#38bdf8' },
          { label: 'Critically Low', sub: '< 10th percentile', value: pointData.filter((p: any) => p.percentile < 10).length || '—', color: '#ef4444' },
          { label: 'Above Normal', sub: '> 75th percentile', value: pointData.filter((p: any) => p.percentile > 75).length || '—', color: '#10b981' },
          { label: 'Data Latency', sub: 'Real-time', value: '15 min', color: '#94a3b8' },
        ];
      case 'drought':
        return [
          { label: 'Drought Coverage', sub: 'US land area affected', value: activeDroughtAlerts > 0 ? `${activeDroughtAlerts}%` : '—', color: '#d97706' },
          { label: 'Severe+ (D2–D4)', sub: 'Intense drought zones', value: geoJSON?.features?.filter((f: any) => ['D2','D3','D4'].includes(f.properties?.DM))?.length ?? '—', color: '#ef4444' },
          { label: 'Categories', sub: 'D0 through D4', value: 5, color: '#64748b' },
          { label: 'Last Updated', sub: 'NDMC weekly release', value: 'Weekly', color: '#64748b' },
        ];
      default:
        return [];
    }
  })();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f8fafc', color: '#0f172a', fontFamily: 'inherit' }}>

      {/* HEADER */}
      <header style={{ flexShrink: 0, padding: '14px 20px', background: '#ffffff', borderBottom: '1px solid #e2e8f0', position: 'relative', zIndex: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>

          {/* Left: vertical name + badge */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 7px', borderRadius: 4, background: '#f1f5f9', color: '#475569', fontFamily: 'monospace', border: '1px solid #e2e8f0' }}>{activeV.icon}</span>
              <span style={{ fontWeight: 800, fontSize: 18, color: '#0f172a', letterSpacing: '-0.02em' }}>{activeV.label}</span>
              <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' }}>
                {activeV.source}
              </span>
              {globalBrief?.enso && (
                <span style={{
                  fontSize: 11, fontWeight: 700, padding: '2px 10px', borderRadius: 20,
                  background: globalBrief.enso.phase === 'La Niña' ? '#eff6ff' : globalBrief.enso.phase === 'El Niño' ? '#fef2f2' : '#f8fafc',
                  color: globalBrief.enso.phase === 'La Niña' ? '#1d4ed8' : globalBrief.enso.phase === 'El Niño' ? '#dc2626' : '#64748b',
                  border: '1px solid currentColor'
                }}>
                  ENSO: {globalBrief.enso.phase}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', paddingLeft: 36 }}>{activeV.detail}</div>
          </div>

          {/* Right: controls */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>Updated {lastUpdated}</span>
            {roiBbox && (
              <span
                title={`Region: ${roiBbox.map(n => n.toFixed(1)).join(', ')}`}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' }}
              >
                My Region
                <button
                  onClick={() => setRoiBbox(null)}
                  style={{ background: 'none', border: 'none', color: '#059669', cursor: 'pointer', fontWeight: 700, padding: 0, lineHeight: 1 }}
                >
                  ×
                </button>
              </span>
            )}
            {pendingBbox && sidePanelMode === 'signals' && (
              <>
                <button
                  onClick={handleSetRoi}
                  style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 700, background: '#059669', color: '#fff', border: 'none', cursor: 'pointer', boxShadow: '0 1px 6px rgba(5,150,105,0.35)' }}
                >
                  Set as My Region
                </button>
                <button
                  onClick={handleAnalyzeRegion}
                  style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 700, background: '#0284c7', color: '#fff', border: 'none', cursor: 'pointer', boxShadow: '0 1px 6px rgba(2,132,199,0.35)' }}
                >
                  Analyze Region
                </button>
              </>
            )}
            {(activeVertical === 'climatological' || activeVertical === 'subsurface') && (
              <select
                value={selectedSourceId}
                onChange={(e) => setSelectedSourceId(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #e2e8f0', background: '#fff', color: '#0f172a', fontSize: 12, cursor: 'pointer' }}
              >
                {/* Only sources actually wired to a real raster fetch in fetchVerticalData
                    below belong here — this used to also dump in every unrelated catalog
                    entry from /api/hydro-data/sources (USGS streamflow, drought monitor,
                    GRACE-FO, an unimplemented PRISM/GLEAM/DAYMET that silently served GFS
                    data under the wrong label). Add an option here only once its branch
                    in fetchVerticalData actually fetches that source for real. */}
                <option value="GFS">NOAA GFS (Global)</option>
                <option value="STAGE4">NCEP Stage IV (CONUS)</option>
                <option value="ERA5">ERA5 Reanalysis</option>
                <option value="CHIRPS">CHIRPS Precipitation</option>
              </select>
            )}
            <button
              onClick={refreshData}
              style={{ padding: '6px 14px', borderRadius: 7, fontSize: 12, fontWeight: 600, background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              Refresh
            </button>
          </div>
        </div>

        {/* Stat cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginTop: 12 }}>
          {statCards.map((card) => (
            <div key={card.label} style={{ padding: '10px 14px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: 9, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>{card.label}</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: card.color, letterSpacing: '-0.02em', lineHeight: 1 }}>{card.value}</div>
              <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>{card.sub}</div>
            </div>
          ))}
        </div>
      </header>

      {/* MAP + SIDE PANEL */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', gap: 0, minHeight: 0 }}>

        {/* Map area — 78% */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: '0 0 78%', position: 'relative', minWidth: 0 }}>
          {errorBanner && (
            <div style={{ flexShrink: 0, padding: '10px 20px', fontSize: 12, display: 'flex', justifyContent: 'space-between', background: 'rgba(180,83,9,0.2)', color: '#fbbf24', borderBottom: '1px solid rgba(251,191,36,0.2)' }}>
              <span>{errorBanner.message}</span>
              {errorBanner.dismissible && <button onClick={() => setErrorBanner(null)} style={{ marginLeft: 12, fontWeight: 700, cursor: 'pointer', background: 'none', border: 'none', color: '#fbbf24' }}>×</button>}
            </div>
          )}
          {loading && <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, zIndex: 30, background: 'linear-gradient(90deg, #0284c7, #38bdf8)', animation: 'pulse 1s infinite' }} />}
          <div style={{ flex: 1, position: 'relative', minHeight: 460 }}>
            <HydroMap vertical={activeVertical} data={pointData} geoJSON={geoJSON} rasterUrl={rasterUrl} onBboxSelect={handleBboxDraw} onPointSelect={handlePointSelect} />
          </div>
        </div>

        {/* Side panel — 22% */}
        <div style={{ flex: '0 0 22%', display: 'flex', flexDirection: 'column', background: '#fff', borderLeft: '1px solid #e2e8f0', minWidth: 0 }}>

          {/* Panel header */}
          <div style={{ flexShrink: 0, padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                {sidePanelMode === 'intelligence' ? 'Hydrological Context' : sidePanelMode === 'chat' ? 'Monitor Chat' : sidePanelMode === 'detail' ? (selectedPoint?.name || 'Station Detail') : 'Live Signals'}
              </div>
              <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                {sidePanelMode === 'intelligence'
                  ? 'Selected region analysis'
                  : sidePanelMode === 'chat'
                    ? 'Ask about what\'s on screen · launch a real analysis'
                    : sidePanelMode === 'detail'
                      ? 'History, forecast, and context for this point'
                      : `${signals.length} active signal${signals.length !== 1 ? 's' : ''} · GDACS · EONET · USGS`}
              </div>
            </div>
            {(sidePanelMode === 'intelligence' || sidePanelMode === 'detail') && (
              <button
                onClick={sidePanelMode === 'intelligence' ? handleClearRegion : () => setSidePanelMode('signals')}
                style={{ fontSize: 11, color: '#94a3b8', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
              >
                {sidePanelMode === 'intelligence' ? 'Clear' : 'Close'}
              </button>
            )}
            {sidePanelMode !== 'intelligence' && sidePanelMode !== 'detail' && (
              <button
                onClick={() => setSidePanelMode(sidePanelMode === 'chat' ? 'signals' : 'chat')}
                style={{ fontSize: 11, color: sidePanelMode === 'chat' ? '#0284c7' : '#94a3b8', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
              >
                {sidePanelMode === 'chat' ? 'Signals' : 'Ask'}
              </button>
            )}
          </div>

          {/* Panel description for current vertical */}
          {sidePanelMode === 'signals' && (
            <div style={{ flexShrink: 0, padding: '10px 14px', borderBottom: '1px solid #f1f5f9', background: '#f0f9ff' }}>
              <div style={{ fontSize: 11, color: '#475569', lineHeight: 1.6 }}>
                {activeV.description}
              </div>
              <div style={{ marginTop: 6, fontSize: 10, color: '#94a3b8', fontStyle: 'italic' }}>
                Click "Select Region" on the map, draw a zone, then "Analyze Region" for deep analysis or "Set as My Region" to focus the live view there.
              </div>
            </div>
          )}

          {/* Panel content */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {sidePanelMode === 'intelligence' && selectedBbox ? (
              <IntelligencePanel
                bbox={selectedBbox}
                globalBrief={globalBrief}
                onClear={handleClearRegion}
                projects={projects}
                onLaunchPipeline={async (manifestId, projectPath, tasks) => {
                  try {
                    const token = localStorage.getItem('auth-token') || '';
                    const resp = await fetch('/api/hydro-swarm/launch', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                      body: JSON.stringify({ objective: `${manifestId} analysis`, projectPath, tasks }),
                    });
                    const data = await resp.json();
                    if (data.swarmId) alert(`Swarm launched: ${data.swarmId}`);
                  } catch (e) { console.error(e); }
                }}
              />
            ) : sidePanelMode === 'detail' && selectedPoint ? (
              <MonitorDetailPanel vertical={activeVertical} point={selectedPoint} />
            ) : sidePanelMode === 'chat' ? (
              <MonitorChat
                // Remount on tab switch — each vertical gets its own fresh,
                // clearly-scoped conversation instead of one thread whose
                // answers silently drift as the underlying tab/context changes.
                key={activeVertical}
                context={{
                  activeVertical,
                  activeVerticalLabel: activeV.label,
                  // The actual computed numbers already on screen (stream gauge
                  // counts, percentile breakdowns, etc.) — without these the
                  // assistant can only paraphrase signal titles, not reference
                  // any real figure the user is actually looking at.
                  statCards: statCards.map(c => ({ label: c.label, value: c.value, sub: c.sub })),
                  signals: signals.slice(0, 15).map((s: any) => ({ title: s.title, severity: s.severity, description: s.description })),
                  enso: globalBrief?.enso ?? null,
                  selectedBbox,
                }}
              />
            ) : (
              <HydroSignalFeed signals={signals} loading={loading} />
            )}
          </div>
        </div>
      </div>

      {/* VERTICAL TABS */}
      <div style={{ flexShrink: 0, display: 'flex', background: '#fff', borderTop: '1px solid #e2e8f0' }}>
        {VERTICALS.map((v) => {
          const isActive  = activeVertical === v.id;
          const isHovered = hoveredTab === v.id;
          return (
            <button
              key={v.id}
              onClick={() => setActiveVertical(v.id)}
              onMouseEnter={() => setHoveredTab(v.id)}
              onMouseLeave={() => setHoveredTab(null)}
              style={{
                flex: 1,
                textAlign: 'left',
                padding: '12px 16px',
                background: isActive ? '#eff6ff' : isHovered ? '#f8fafc' : 'transparent',
                borderTop: `2px solid ${isActive ? '#2563eb' : 'transparent'}`,
                borderBottom: 'none', borderLeft: 'none', borderRight: '1px solid #f1f5f9',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 5px', borderRadius: 3, background: isActive ? '#dbeafe' : '#f1f5f9', color: isActive ? '#1d4ed8' : '#94a3b8', fontFamily: 'monospace' }}>{v.icon}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: isActive ? '#1d4ed8' : isHovered ? '#334155' : '#64748b', whiteSpace: 'nowrap' }}>
                  {v.label}
                </span>
              </div>
              <div style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {v.source}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
