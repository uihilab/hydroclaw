/**
 * server/pollers/normalizers.js
 * ───────────────────────────────
 * One function per polled Hydro Monitor vertical. Each calls this server's own
 * already-real data endpoints (server/routes/hydro-data.js,
 * server/routes/hydro-intelligence.js) — the same ones the frontend used to
 * call directly on every tab switch — and reshapes the response into the
 * exact {geoJSON, pointData, signals} structure src/components/hydro-monitor/
 * view/HydroMonitor.tsx already knows how to render. This is a straight port
 * of the parsing logic that used to live inline in HydroMonitor.tsx's
 * fetchVerticalData, moved server-side so a background poller can run it
 * instead of the browser re-fetching on every tab switch.
 *
 * `climatological` deliberately has no normalizer here — its payload is a
 * 500MB+ raster the browser downloads and decodes itself via the sciwrid WASM
 * pipeline; see pollerWorker.js for its lightweight freshness-only check.
 */

import { discoverActiveSites } from './usgsSiteDiscovery.js';
import { discoverSnotelStations } from './snotelDiscovery.js';
import { discoverEccStations, fetchEccLatestReading } from './eccHydrometricDiscovery.js';

const WILDFIRE_BBOX = 'world'; // FIRMS API accepts the literal string 'world' for global coverage

/**
 * Region of Interest filter — `bbox` is [lonMin, latMin, lonMax, latMax] or
 * null (no filter, today's nationwide default). Discovery/caching stays
 * unscoped (site rosters are the same regardless of ROI); this is applied as
 * a final filter on the point list so a scoped poller only shows what the
 * user actually asked to see.
 */
function inBbox(bbox, lat, lon) {
  if (!bbox) return true;
  if (lat == null || lon == null) return false;
  const [lonMin, latMin, lonMax, latMax] = bbox;
  return lon >= lonMin && lon <= lonMax && lat >= latMin && lat <= latMax;
}

async function fetchJson(baseUrl, token, path) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `HTTP ${res.status} from ${path}`);
  }
  return res.json();
}

const droughtLabels = [
  'D0 — Abnormally Dry', 'D1 — Moderate Drought', 'D2 — Severe Drought',
  'D3 — Extreme Drought', 'D4 — Exceptional Drought',
];

const HAZARD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // this vertical is "what's happening now," not an archive

async function normalizeGlobalHazards(baseUrl, token) {
  // allSettled, not all — a newsfeed merging several independent sources should
  // degrade gracefully (fewer stories) when one source is slow/down, not go
  // blank for all of them because one failed.
  const [gdacsR, eonetR, quakesR, nwsR] = await Promise.allSettled([
    fetchJson(baseUrl, token, '/api/hydro-intelligence/gdacs'),
    fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50').then(r => r.json()),
    fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson').then(r => r.json()),
    fetchJson(baseUrl, token, '/api/hydro-data/noaa-nws-alerts'),
  ]);
  const gdacs = gdacsR.status === 'fulfilled' ? gdacsR.value : { features: [] };
  const eonet = eonetR.status === 'fulfilled' ? eonetR.value : { events: [] };
  const quakes = quakesR.status === 'fulfilled' ? quakesR.value : { features: [] };
  const nwsAlerts = nwsR.status === 'fulfilled' ? nwsR.value : [];

  const allSignals = [];
  let severeCount = 0;
  const cutoff = Date.now() - HAZARD_MAX_AGE_MS;
  const isRecent = (ms) => !isNaN(ms) && ms >= cutoff;

  (gdacs.features || []).forEach((f, i) => {
    const props = f.properties || {};
    const sevStr = (props.alertlevel || props.severity || '').toLowerCase();
    const alertScore = parseFloat(props.alertscore ?? props.alertScore ?? 0);
    const lat = props.lat ?? f.geometry?.coordinates?.[1];
    const lon = props.lon ?? f.geometry?.coordinates?.[0];
    const titleRaw = (props.title || '').replace(/<[^>]+>/g, '').trim();
    const countryFromTitle = titleRaw.includes(' in ') ? titleRaw.split(' in ').slice(1).join(' in ').trim() : '';
    const country = props.country || props.countryname || props.Country || countryFromTitle || '';
    const eventTime = new Date(props.pubDate || props.fromdate || 0).getTime();
    if (!isRecent(eventTime)) return; // this vertical is "what's happening now" — GDACS keeps long-running events listed for weeks

    let severityLevel = 'none';
    if (sevStr === 'red' || alertScore >= 2.5) { severityLevel = 'emergency'; severeCount++; }
    else if (sevStr === 'orange' || alertScore >= 1.5) { severityLevel = 'warning'; severeCount++; }
    else if (sevStr === 'green' || alertScore >= 0.5 || sevStr) { severityLevel = 'watch'; }

    if (i < 40 || severityLevel !== 'none') {
      const evType = props.eventtype || props.eventType || props.event_type || '';
      const evTypeLabel = { FL: 'Flood', TC: 'Tropical Cyclone', EQ: 'Earthquake', VO: 'Volcano', DR: 'Drought', WF: 'Wildfire', TS: 'Tsunami' };
      const gdacsUrl = props.url || (props.eventid ? `https://gdacs.org/report.aspx?eventtype=${evType}&eventid=${props.eventid}` : '');
      allSignals.push({
        id: `sig-gdacs-${i}`, vertical: 'global-hazards', severity: severityLevel,
        title: titleRaw || 'GDACS Alert',
        description: (props.description || '').replace(/<[^>]+>/g, '').trim() || `${evTypeLabel[evType] || evType} event reported by GDACS.`,
        timestamp: new Date(eventTime).toISOString(),
        eventType: evTypeLabel[evType] || evType || 'Hazard', country, alertScore, source: 'GDACS',
        gdacsUrl: gdacsUrl || undefined,
        affectedPop: props.population ? parseInt(String(props.population)) : undefined,
        lat: lat ? parseFloat(lat) : undefined, lon: lon ? parseFloat(lon) : undefined,
      });
    }
  });

  (eonet.events || []).slice(0, 25).forEach((ev, i) => {
    const cat = ev.categories?.[0]?.title || 'Natural Event';
    const geo = ev.geometry?.[ev.geometry?.length - 1]; // most recent update, not the (often stale) first point
    const lat = geo?.coordinates?.[1];
    const lon = geo?.coordinates?.[0];
    const eventTime = new Date(geo?.date || 0).getTime();
    if (!isRecent(eventTime)) return; // EONET's "open" events can be months-old with no recent update
    const sev = ['Severe Storms', 'Volcanoes', 'Wildfires'].includes(cat) ? 'warning' : 'watch';
    allSignals.push({
      id: `sig-eonet-${i}`, vertical: 'global-hazards', severity: sev,
      title: ev.title || cat,
      description: `Open event tracked by NASA EONET. Category: ${cat}.`,
      timestamp: new Date(eventTime).toISOString(),
      eventType: cat, country: '', alertScore: sev === 'warning' ? 1.5 : 0.5, source: 'EONET',
      gdacsUrl: ev.sources?.[0]?.url || undefined,
      lat: lat ? parseFloat(lat) : undefined, lon: lon ? parseFloat(lon) : undefined,
    });
  });

  (quakes.features || []).slice(0, 20).forEach((f, i) => {
    const props = f.properties || {};
    const mag = props.mag ?? 0;
    const place = props.place || 'Unknown location';
    const sev = mag >= 6.5 ? 'emergency' : mag >= 5.5 ? 'warning' : 'watch';
    const lat = f.geometry?.coordinates?.[1];
    const lon = f.geometry?.coordinates?.[0];
    const depth = f.geometry?.coordinates?.[2];
    allSignals.push({
      id: `sig-usgs-eq-${i}`, vertical: 'global-hazards', severity: sev,
      title: `M${mag.toFixed(1)} Earthquake — ${place}`,
      description: `Magnitude ${mag.toFixed(1)} earthquake at ${depth ? depth.toFixed(0) + ' km depth' : 'unknown depth'}. ${place}.`,
      timestamp: new Date(props.time || Date.now()).toISOString(),
      eventType: 'Earthquake', country: place.includes(', ') ? place.split(', ').pop() || '' : '', source: 'USGS',
      alertScore: Math.max(0, (mag - 4) / 2), gdacsUrl: props.url || undefined,
      lat: lat ?? undefined, lon: lon ?? undefined,
    });
  });

  // NOAA NWS active flood/severe-weather alerts — real-time by construction
  // (an "active" alert has no stale-date problem), adds a 4th independent
  // source rather than leaning on GDACS alone for US coverage.
  (Array.isArray(nwsAlerts) ? nwsAlerts : []).forEach((alert, i) => {
    const coords = alert.geometry?.coordinates;
    const flatten = (arr) => Array.isArray(arr[0]) ? flatten(arr[0]) : arr;
    const [lon, lat] = coords ? flatten(coords) : [undefined, undefined];
    const sev = /warning/i.test(alert.severity || alert.event || '') ? 'warning' : 'watch';
    if (sev === 'warning') severeCount++;
    allSignals.push({
      id: `sig-nws-${i}`, vertical: 'global-hazards', severity: sev,
      title: alert.event || 'NWS Alert',
      description: `${alert.headline || alert.area || 'Active weather alert'}`.slice(0, 300),
      timestamp: new Date().toISOString(),
      eventType: alert.event || 'Weather Alert', country: 'US', source: 'NWS',
      alertScore: sev === 'warning' ? 1.5 : 0.5,
      lat, lon,
    });
  });

  return { geoJSON: gdacs, pointData: [], signals: allSignals, activeDroughtAlerts: severeCount };
}

/** Percentile rank (0-100) of `value` within `series`. */
function percentileRank(series, value) {
  const clean = series.filter(v => v != null && !isNaN(v));
  if (clean.length < 5 || value == null) return null;
  const below = clean.filter(v => v <= value).length;
  return Math.round((below / clean.length) * 100);
}

/**
 * QA/QC for a raw USGS/AWDB reading series before it's shown or used to rank
 * anything: drops nulls, known sentinel "no data" placeholders (USGS uses
 * -999999; AWDB and others sometimes use -9999), values outside a physically
 * possible range for the parameter, and statistical outliers via median
 * absolute deviation (MAD) — robust to the skewed, spiky distributions
 * typical of hydrology data, unlike a plain standard-deviation cutoff.
 * Takes/returns {value, t}[] pairs so a rejected latest reading doesn't leave
 * its timestamp mismatched with an older value that replaces it.
 */
function qaqcSeries(rawPoints, { min = -Infinity, max = Infinity, madThreshold = 6 } = {}) {
  const sane = rawPoints.filter(p =>
    p.value != null && !isNaN(p.value) && p.value !== -999999 && p.value !== -9999 && p.value > min && p.value < max
  );
  if (sane.length < 5) return sane; // too few points to judge outliers meaningfully
  const vals = sane.map(p => p.value);
  const sorted = [...vals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const deviations = vals.map(v => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = deviations[Math.floor(deviations.length / 2)] || 0;
  if (mad === 0) return sane; // no spread to judge against (e.g. a flat record)
  return sane.filter(p => Math.abs(p.value - median) / (mad * 1.4826) <= madThreshold);
}

async function normalizeSurface(baseUrl, token, bbox = null) {
  // Real, dynamically-discovered USGS gauges (per-state site search, cached
  // 24h) instead of a fixed 16-site sample — see usgsSiteDiscovery.js.
  const siteIds = await discoverActiveSites('00060', 'ST', { maxPerState: 4 });
  const data = await fetchJson(baseUrl, token, `/api/hydro-data/usgs/streamflow?site=${siteIds.join(',')}&period=30d`);
  const sites = data.data || [];
  const pointData = [];
  const signals = sites.map((site, i) => {
    // Streamflow can't realistically go far negative (small negatives happen
    // from tidal/backwater effects) and USGS's own -999999 sentinel means "no
    // data" — both must be scrubbed before this site's own reading distribution
    // is used to judge anything, otherwise one bad sensor reading skews the
    // percentile and severity for every other reading at that site.
    const qaqcd = qaqcSeries((site.data || []).map(d => ({ value: d.value, t: d.datetime })), { min: -5 });
    const values = qaqcd.map(p => p.value);
    const latestValid = qaqcd[qaqcd.length - 1];
    const val = latestValid?.value ?? null;
    const time = latestValid?.t ? new Date(latestValid.t).toLocaleString() : null;
    const pct = percentileRank(values, val);
    const severity = pct != null ? (pct <= 10 ? 'warning' : pct >= 90 ? 'moderate' : 'none') : (val > 10000 ? 'warning' : 'none');

    if (site.lat && site.lon) {
      pointData.push({ lat: site.lat, lon: site.lon, name: site.siteName, value: val, unit: site.unit || 'ft³/s', percentile: pct ?? undefined, severity, site: site.site, source: 'USGS' });
    }

    return {
      id: `sig-sf-${site.site}-${i}`, vertical: 'surface', severity,
      title: site.siteName || `USGS ${site.site}`,
      description: val != null
        ? `${val.toLocaleString()} ${site.unit || 'ft³/s'}${time ? ` at ${time}` : ''}${pct != null ? ` — ${pct}th percentile of the last 30 days` : ''}`
        : 'No recent reading available (or all readings failed QA/QC).',
      timestamp: new Date().toISOString(),
      source: 'USGS',
    };
  });

  // A real second country, not just a smarter US search — ECCC's API only
  // supports one station per request (see eccHydrometricDiscovery.js), so
  // this is N parallel single-station calls rather than one batched query.
  try {
    const eccStations = await discoverEccStations({ maxPerProvince: 3 });
    const eccResults = await Promise.all(eccStations.map(async (st) => {
      const reading = await fetchEccLatestReading(st.stationNumber);
      return { st, reading };
    }));
    eccResults.forEach(({ st, reading }, i) => {
      const val = reading?.dischargeCms;
      const hasVal = val != null && !isNaN(val) && val >= 0;
      const severity = hasVal && val > 1000 ? 'moderate' : 'none'; // no historical record fetched yet for a real percentile — see plan notes
      pointData.push({ lat: st.lat, lon: st.lon, name: st.name, value: hasVal ? val : null, unit: 'm³/s', severity, source: 'ECCC', stationNumber: st.stationNumber });
      signals.push({
        id: `sig-eccc-${st.stationNumber}-${i}`, vertical: 'surface', severity,
        title: st.name || `ECCC ${st.stationNumber}`,
        description: hasVal
          ? `${val.toLocaleString()} m³/s${reading.datetime ? ` at ${new Date(reading.datetime).toLocaleString()}` : ''} (${st.province})`
          : 'No recent reading available.',
        timestamp: new Date().toISOString(),
        source: 'ECCC',
      });
    });
  } catch (err) {
    console.error('[normalizeSurface] ECCC merge failed (continuing with USGS only):', err.message);
  }

  return { geoJSON: null, pointData: pointData.filter(p => inBbox(bbox, p.lat, p.lon)), signals, activeDroughtAlerts: 0 };
}

async function normalizeGroundwater(baseUrl, token, bbox = null) {
  // Real, dynamically-discovered USGS wells instead of a fixed 10-site sample.
  const siteIds = await discoverActiveSites('72019', 'GW', { maxPerState: 3 });
  // 90 days gives enough of each site's own record to rank the latest
  // reading against (percentile), instead of a single flat depth threshold.
  const data = await fetchJson(baseUrl, token, `/api/hydro-data/usgs/groundwater?site=${siteIds.join(',')}&period=90d`);
  const sites = data.data || [];
  const pointData = [];
  const signals = sites.map((site, i) => {
    // Depth-to-water can legitimately go slightly negative for a flowing/artesian
    // well, so don't blanket-reject negatives — just scrub USGS's -999999
    // "no data" sentinel and statistical outliers (a stuck/miscalibrated sensor).
    const qaqcd = qaqcSeries((site.data || []).map(d => ({ value: d.depthToWater, t: d.date })));
    const values = qaqcd.map(p => p.value);
    const latestValid = qaqcd[qaqcd.length - 1];
    const depth = latestValid?.value ?? null;
    const date = latestValid?.t ? new Date(latestValid.t).toLocaleDateString() : null;
    // Deeper water table = higher percentile here (closer to this site's own driest reading in the window)
    const pct = percentileRank(values, depth);
    const severity = pct != null ? (pct >= 90 ? 'warning' : pct >= 75 ? 'moderate' : 'none') : (depth > 50 ? 'warning' : 'none');

    if (site.lat && site.lon) {
      pointData.push({ lat: site.lat, lon: site.lon, name: site.siteName, value: depth, unit: 'ft bls', percentile: pct ?? undefined, site: site.site });
    }

    return {
      id: `sig-gw-${site.site}-${i}`, vertical: 'groundwater', severity,
      title: site.siteName || `USGS GW ${site.site}`,
      description: depth != null
        ? `Depth to water: ${depth.toFixed(1)} ft below land surface${date ? ` (${date})` : ''}${pct != null ? ` — ${pct}th percentile of the last 90 days` : ''}`
        : 'No recent measurement available.',
      timestamp: new Date().toISOString(),
    };
  });
  return { geoJSON: null, pointData: pointData.filter(p => inBbox(bbox, p.lat, p.lon)), signals, activeDroughtAlerts: 0 };
}

async function normalizeDrought(baseUrl, token) {
  const data = await fetchJson(baseUrl, token, '/api/hydro-data/drought-monitor?region=US');
  const severeFeat = (data.features || []).filter(f => f.properties?.DM >= 3);
  const byCategory = {};
  (data.features || []).forEach(f => {
    const dm = f.properties?.DM ?? 0;
    if (!byCategory[dm]) byCategory[dm] = [];
    byCategory[dm].push(f);
  });
  const signals = Object.entries(byCategory)
    .sort(([a], [b]) => Number(b) - Number(a))
    .map(([dmStr, features]) => {
      const dm = Number(dmStr);
      const totalArea = features.reduce((sum, f) => sum + (f.properties?.Shape_Area || 0), 0);
      const states = [...new Set(features.map(f => f.properties?.STATE || f.properties?.Name || '').filter(Boolean))].slice(0, 5);
      return {
        id: `sig-dr-cat-${dm}`, vertical: 'drought', severity: dm >= 3 ? 'warning' : dm >= 1 ? 'moderate' : 'none',
        title: droughtLabels[dm] ?? `D${dm} Drought`,
        description: `${features.length} polygon${features.length > 1 ? 's' : ''} — ${(totalArea / 1e9).toFixed(1)} M km²${states.length > 0 ? ` — Regions: ${states.join(', ')}` : ''}`,
        timestamp: new Date().toISOString(),
      };
    });
  return { geoJSON: data, pointData: [], signals, activeDroughtAlerts: severeFeat.length };
}

async function normalizeWildfire(baseUrl, token) {
  // FIRMS needs a free server-side API key (FIRMS_MAP_KEY) — genuinely absent
  // until an operator configures one. Rather than showing nothing until then,
  // always also pull NASA EONET's "Wildfires" category (keyless, global,
  // already used by the global-hazards vertical) so this tab shows something
  // real immediately; FIRMS adds much higher-resolution hotspot detections on
  // top once a key is configured.
  const [firmsResult, eonet] = await Promise.allSettled([
    fetchJson(baseUrl, token, `/api/hydro-data/firms?days=1&bbox=${WILDFIRE_BBOX}`),
    fetch('https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=50').then(r => r.json()),
  ]);

  const pointData = [];
  const signals = [];
  let firmsError = null;

  if (firmsResult.status === 'fulfilled') {
    const hotspots = firmsResult.value.data || [];
    hotspots.forEach((h, i) => {
      if (h.lat && h.lon) {
        pointData.push({
          lat: h.lat, lon: h.lon, name: h.name || 'Fire detection', value: h.brightness, unit: 'K',
          severity: h.confidence === 'high' || h.confidence >= 80 ? 'warning' : 'none',
          brightness: h.brightness, confidence: h.confidence, acqDate: h.acqDate, acqTime: h.acqTime, satellite: h.satellite,
        });
      }
      signals.push({
        id: `sig-fire-${i}`, vertical: 'wildfire', severity: h.confidence === 'high' || h.confidence >= 80 ? 'warning' : 'none',
        title: `Active fire detection${h.confidence ? ` — ${h.confidence} confidence` : ''}`,
        description: `Brightness ${h.brightness ?? '—'} K · Detected ${h.acqDate || 'recently'} (${h.satellite || 'VIIRS'})`,
        timestamp: new Date().toISOString(),
      });
    });
  } else {
    firmsError = firmsResult.reason?.message || 'FIRMS unavailable';
  }

  if (eonet.status === 'fulfilled') {
    (eonet.value.events || []).forEach((ev, i) => {
      const geo = ev.geometry?.[ev.geometry.length - 1];
      const lat = geo?.coordinates?.[1];
      const lon = geo?.coordinates?.[0];
      if (lat && lon) {
        pointData.push({ lat, lon, name: ev.title || 'Wildfire event', value: null, unit: '', severity: 'watch' });
      }
      signals.push({
        id: `sig-eonet-fire-${i}`, vertical: 'wildfire', severity: 'watch',
        title: ev.title || 'Wildfire event',
        description: `Tracked by NASA EONET${geo?.date ? ` · last update ${new Date(geo.date).toLocaleDateString()}` : ''}.`,
        timestamp: new Date(geo?.date || Date.now()).toISOString(),
      });
    });
  }

  // Only surface the FIRMS error if EONET also came back empty — otherwise
  // there's real data on screen and the missing key is a secondary detail.
  if (firmsError && signals.length === 0) throw new Error(firmsError);

  return { geoJSON: null, pointData, signals, activeDroughtAlerts: 0 };
}

async function normalizeSnow(baseUrl, token, bbox = null) {
  // Real, dynamically-discovered SNOTEL roster (fetched once, filtered
  // client-side to the true SNTL network — see snotelDiscovery.js) instead
  // of a fixed 10-station sample. SNOTEL genuinely only exists in the
  // mountain-west/Alaska — that's the real network footprint, not a gap.
  const stationList = await discoverSnotelStations({ maxPerState: 12 });
  const tripletParam = stationList.map(s => s.stationTriplet).join(',');
  const data = await fetchJson(baseUrl, token, `/api/hydro-data/snotel?stations=${encodeURIComponent(tripletParam)}`);
  // SWE/snow depth can't be negative — AWDB reports a sentinel negative value
  // for a sensor that's offline rather than omitting the field entirely.
  const clean = (v) => (v != null && !isNaN(v) && v >= 0 ? v : null);
  const stations = (data.data || []).map(s => ({ ...s, sweIn: clean(s.sweIn), snowDepthIn: clean(s.snowDepthIn) }));
  const pointData = stations
    .filter(s => s.lat && s.lon && inBbox(bbox, s.lat, s.lon))
    .map(s => ({ lat: s.lat, lon: s.lon, name: s.name, value: s.sweIn, unit: 'in SWE', stationTriplet: s.stationTriplet }));
  const signals = stations.map((s, i) => ({
    id: `sig-snotel-${i}`, vertical: 'snow', severity: 'none',
    title: s.name || `SNOTEL ${s.stationTriplet}`,
    description: s.sweIn != null ? `SWE: ${s.sweIn.toFixed(1)} in${s.snowDepthIn != null ? ` · Snow depth: ${s.snowDepthIn.toFixed(0)} in` : ''}` : 'No recent reading available.',
    timestamp: new Date().toISOString(),
  }));
  return { geoJSON: null, pointData, signals, activeDroughtAlerts: 0 };
}

export const NORMALIZERS = {
  'global-hazards': normalizeGlobalHazards,
  'surface': normalizeSurface,
  'groundwater': normalizeGroundwater,
  'drought': normalizeDrought,
  'wildfire': normalizeWildfire,
  'snow': normalizeSnow,
};

// Poll cadence per vertical, matched to how often each source actually
// publishes (see each VERTICALS[].detail string in HydroMonitor.tsx).
export const POLL_INTERVAL_MS = {
  'surface': 15 * 60 * 1000,
  'groundwater': 15 * 60 * 1000,
  'global-hazards': 60 * 60 * 1000,
  'snow': 60 * 60 * 1000,
  'wildfire': 4 * 60 * 60 * 1000,
  'drought': 6 * 60 * 60 * 1000,
};
