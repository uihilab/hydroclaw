import React, { useState, useEffect, useRef, useCallback } from 'react';
import { authenticatedFetch } from '../../../utils/api.js';
import { saveToCache, loadFromCache } from '../../../utils/indexedDB';
import { HydroMap } from './HydroMap';
import { HydroSignalFeed } from './HydroSignalFeed';
import { IntelligencePanel } from './IntelligencePanel';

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
    label: 'US Surface Water',
    icon: 'SW',
    source: 'USGS WaterWatch · NWIS',
    description: '8,785 stream gauges across the United States with real-time stage and discharge. Percentile-ranked against 30-year historical record.',
    detail: 'Color = flow percentile · Blue = above normal · Red = critically low · Updated every 15 min',
  },
  {
    id: 'drought',
    label: 'US Drought Monitor',
    icon: 'DM',
    source: 'NOAA CPC · ESRI · NDMC',
    description: 'Official US Drought Monitor polygons from the National Drought Mitigation Center. Covers D0 (Abnormally Dry) through D4 (Exceptional Drought).',
    detail: 'Updated weekly (Tuesday) · Combines streamflow, soil moisture, SPI & PDSI · Covers contiguous US',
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
// USGS groundwater monitoring sites — distributed across aquifer regions
const GROUNDWATER_SITES = '434400121275801,355328089232401,334707117192001,410000105482302,290400099092201,391516085584501,452530121195001,345508096482401,320254097372701,470400104001901';
// USGS vadose zone / shallow soil moisture monitoring sites
const SUBSURFACE_SITES = '385831104185301,384234104114101,330018109381801,375721107433601,370818108024201,410502114374201,460538110595701,432019112301401,345124111392701,361538112084701,382107104335001,363540117304501';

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
  const [sidePanelMode, setSidePanelMode] = useState<'signals' | 'intelligence'>('signals');
  const [globalBrief, setGlobalBrief] = useState<any>(null);
  const [projects, setProjects] = useState<any[]>([]);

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

  /**
   * In-memory vertical cache — survives tab switches within the same session.
   * Key: `${vertical}|${sourceId}`. Cleared per-key on explicit Refresh.
   */
  const verticalCache = useRef<Map<string, VerticalState>>(new Map());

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
  }, []);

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
        rasterUrlToUse = `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${dateStr}/00/atmos/gfs.t00z.pgrb2.0p25.f000`;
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
        rasterUrlToUse = 'error:auth';
        title = 'ERA5 Reanalysis';
        desc = 'CDS API credentials required. Configure in Settings.';
      } else if (selectedSourceId === 'CHIRPS') {
        rasterUrlToUse = 'error:auth';
        title = 'CHIRPS v2.0 Precipitation';
        desc = 'UCSB CHIRPS server access required.';
      } else {
        rasterUrlToUse = `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${dateStr}/00/atmos/gfs.t00z.pgrb2.0p25.f000`;
        title = selectedSourceId;
        desc = 'Streaming from GFS default.';
      }

      if (vertical === 'climatological') {
        const resolvedRaster = rasterUrlToUse === 'error:auth' ? undefined : rasterUrlToUse;
        const resolvedError = rasterUrlToUse === 'error:auth'
          ? { message: `${title}: credentials required. Configure in Settings.`, dismissible: true }
          : null;
        const resolved: VerticalState = {
          geoJSON: null,
          pointData: [],
          signals: [{
            id: 'sig-raster-clim',
            vertical: 'climatological',
            severity: rasterUrlToUse === 'error:auth' ? 'warning' : 'none',
            title,
            description: desc,
            timestamp: new Date().toISOString(),
          }],
          rasterUrl: resolvedRaster,
          errorBanner: resolvedError,
          lastUpdated: new Date().toLocaleTimeString(),
          activeDroughtAlerts: 0,
          status: 'Live',
        };
        verticalCache.current.set(memKey, resolved);
        applyState(resolved);
        setLoading(false);
        return;
      }

      // Subsurface: apply raster portion now; then fall through to USGS fetch below
      if (rasterUrlToUse === 'error:auth') {
        setErrorBanner({ message: `${title}: credentials required. Configure in Settings.`, dismissible: true });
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
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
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
      };

      // Store in memory; next tab switch is instant
      verticalCache.current.set(memKey, resolved);
      applyState(resolved);

    } catch (e: any) {
      setStatus('Offline');
      setErrorBanner({ message: `Error loading ${vertical} data: ${e.message}`, dismissible: true });
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSourceId, applyState]);

  /** Explicit refresh — busts in-memory cache for this vertical then re-fetches. */
  const refreshData = useCallback(() => {
    const memKey = `${activeVertical}|${selectedSourceId}`;
    verticalCache.current.delete(memKey);
    fetchVerticalData(activeVertical, true);
  }, [activeVertical, selectedSourceId, fetchVerticalData]);

  useEffect(() => { fetchSources(); }, []);
  useEffect(() => { fetchVerticalData(activeVertical); }, [activeVertical, selectedSourceId, fetchVerticalData]);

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
          { label: 'Render Engine', sub: 'In-browser WASM', value: 'sciwrid', color: '#a78bfa' },
        ];
      case 'surface':
        return [
          { label: 'Stream Gauges', sub: 'USGS NWIS network', value: pointData.length > 0 ? pointData.length.toLocaleString() : '8,785', color: '#38bdf8' },
          { label: 'Critically Low', sub: '< 10th percentile', value: pointData.filter((p: any) => p.percentile < 10).length || '—', color: '#ef4444' },
          { label: 'Above Normal', sub: '> 75th percentile', value: pointData.filter((p: any) => p.percentile > 75).length || '—', color: '#10b981' },
          { label: 'Data Latency', sub: 'USGS real-time', value: '15 min', color: '#94a3b8' },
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
            {pendingBbox && sidePanelMode === 'signals' && (
              <button
                onClick={handleAnalyzeRegion}
                style={{ padding: '7px 16px', borderRadius: 7, fontSize: 12, fontWeight: 700, background: '#0284c7', color: '#fff', border: 'none', cursor: 'pointer', boxShadow: '0 1px 6px rgba(2,132,199,0.35)' }}
              >
                Analyze Region
              </button>
            )}
            {(activeVertical === 'climatological' || activeVertical === 'subsurface') && (
              <select
                value={selectedSourceId}
                onChange={(e) => setSelectedSourceId(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #e2e8f0', background: '#fff', color: '#0f172a', fontSize: 12, cursor: 'pointer' }}
              >
                <option value="GFS">NOAA GFS (Global)</option>
                <option value="STAGE4">NCEP Stage IV (CONUS)</option>
                <option value="ERA5">ERA5 Reanalysis</option>
                <option value="CHIRPS">CHIRPS Precipitation</option>
                {sources.map(src =>
                  !['GFS', 'STAGE4', 'ERA5', 'CHIRPS'].includes(src.id) &&
                  <option key={src.id} value={src.id}>{src.name}</option>
                )}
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
            <HydroMap vertical={activeVertical} data={pointData} geoJSON={geoJSON} rasterUrl={rasterUrl} onBboxSelect={handleBboxDraw} />
          </div>
        </div>

        {/* Side panel — 22% */}
        <div style={{ flex: '0 0 22%', display: 'flex', flexDirection: 'column', background: '#fff', borderLeft: '1px solid #e2e8f0', minWidth: 0 }}>

          {/* Panel header */}
          <div style={{ flexShrink: 0, padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                {sidePanelMode === 'intelligence' ? 'Hydrological Context' : 'Live Signals'}
              </div>
              <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                {sidePanelMode === 'intelligence' ? 'Selected region analysis' : `${signals.length} active signal${signals.length !== 1 ? 's' : ''} · GDACS · EONET · USGS`}
              </div>
            </div>
            {sidePanelMode === 'intelligence' && (
              <button onClick={handleClearRegion} style={{ fontSize: 11, color: '#94a3b8', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Clear</button>
            )}
          </div>

          {/* Panel description for current vertical */}
          {sidePanelMode === 'signals' && (
            <div style={{ flexShrink: 0, padding: '10px 14px', borderBottom: '1px solid #f1f5f9', background: '#f0f9ff' }}>
              <div style={{ fontSize: 11, color: '#475569', lineHeight: 1.6 }}>
                {activeV.description}
              </div>
              <div style={{ marginTop: 6, fontSize: 10, color: '#94a3b8', fontStyle: 'italic' }}>
                Click "Select Region" on the map, draw a zone, then "Analyze Region" for deep analysis.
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
                    const token = localStorage.getItem('auth_token') || '';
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
