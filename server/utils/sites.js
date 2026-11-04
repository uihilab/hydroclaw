/**
 * server/utils/sites.js
 * ─────────────────────
 * Stations, gages and wells in an area, across monitoring networks, with the
 * length of each one's record: what an agent (find_sites) or a user needs to
 * choose the site of a study. All services are open and need no key.
 *
 *   stream, well, lake, spring, estuary   USGS Water Data OGC API (monitoring
 *                                          locations; record span of daily values)
 *   tide                                   NOAA CO-OPS water-level stations
 *   weather                                GHCN-Daily (station inventory, PRCP years),
 *                                          cached in ~/.hydroclaw/cache for 30 days
 *   snow                                   NRCS SNOTEL (AWDB REST)
 *   water_quality                          Water Quality Portal stations (sample counts)
 *
 * The area is a bbox, a point with a radius, or else the study's area from its scope.
 */
import { createWriteStream, existsSync, promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { readBrief } from './scope.js';

const USGS = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections';
const CACHE = path.join(os.homedir(), '.hydroclaw', 'cache');
const MAX_SPAN_DEG = 10;
// NRCS's firewall refuses a bare product name; this form passes everywhere.
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; HydroClaw/1.0; +https://github.com/uihilab/hydroclaw)' };
const STUDY_MIN_RADIUS_KM = 25; // a study area smaller than this is searched with its surroundings

// USGS site type code and the daily parameter whose record ranks the sites.
const USGS_TYPES = {
  stream: { code: 'ST', param: '00060', variable: 'discharge' },
  well: { code: 'GW', param: '72019', variable: 'depth to water' },
  lake: { code: 'LK', param: '62614', variable: 'lake elevation' },
  spring: { code: 'SP', param: '00060', variable: 'discharge' },
  estuary: { code: 'ES', param: '00065', variable: 'gage height' },
};
export const SITE_TYPES = [...Object.keys(USGS_TYPES), 'tide', 'weather', 'snow', 'water_quality'];

const years = (start, end) => (start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 3.15576e10 * 10) / 10 : null);
const inBox = (b, lat, lon) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;

function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}

async function usgsItems(collection, query) {
  let url = `${USGS}/${collection}/items?${new URLSearchParams({ ...query, f: 'json', limit: '10000' })}`;
  const out = [];
  while (url) {
    const page = await getJson(url);
    out.push(...(page.features || []));
    url = (page.links || []).find((l) => l.rel === 'next')?.href || null;
  }
  return out;
}

async function usgsSites(type, b) {
  const t = USGS_TYPES[type];
  const box = `${b.west},${b.south},${b.east},${b.north}`;
  const [locs, meta] = await Promise.all([
    usgsItems('monitoring-locations', { site_type_code: t.code, bbox: box }),
    usgsItems('time-series-metadata', { parameter_code: t.param, statistic_id: '00003', bbox: box, skipGeometry: 'true' }),
  ]);
  const span = {};
  for (const f of meta) {
    const p = f.properties || {};
    if (p.computation_period_identifier === 'Daily') span[p.monitoring_location_id] = { start: (p.begin || '').slice(0, 10), end: (p.end || '').slice(0, 10) };
  }
  return locs.map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    const s = span[f.id];
    const area = p.contributing_drainage_area || p.drainage_area;
    return {
      id: f.id.replace(/^USGS-/, ''), name: p.monitoring_location_name, lat, lon,
      record: s ? { variable: `daily ${t.variable}`, start: s.start, end: s.end, years: years(s.start, s.end) } : null,
      ...(area ? { drainage_area_km2: Math.round(area * 2.58999 * 10) / 10 } : {}),
      ...(type === 'well' ? { well_depth_ft: p.well_constructed_depth ?? null, aquifer: p.national_aquifer_code || p.aquifer_code || null } : {}),
    };
  });
}

let coops = null;
async function tideSites(b) {
  coops ??= (await getJson('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=waterlevels&expand=details')).stations || [];
  return coops.filter((s) => inBox(b, s.lat, s.lng)).map((s) => ({
    id: s.id, name: s.name, lat: s.lat, lon: s.lng,
    record: s.details?.established ? { variable: 'hourly water level', start: s.details.established.slice(0, 10), end: null, years: years(s.details.established, new Date().toISOString()) } : null,
    tidal: s.tidal,
  }));
}

/** A NOAA file kept in ~/.hydroclaw/cache and downloaded again after 30 days. */
async function cachedFile(name, url) {
  const file = path.join(CACHE, name);
  const st = await fs.stat(file).catch(() => null);
  if (st && Date.now() - st.mtimeMs < 30 * 86400000) return file;
  await fs.mkdir(CACHE, { recursive: true });
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  const tmp = `${file}.${process.pid}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  await fs.rename(tmp, file);
  return file;
}

async function weatherSites(b) {
  const base = 'https://www.ncei.noaa.gov/pub/data/ghcn/daily';
  const [inv, sta] = await Promise.all([cachedFile('ghcnd-inventory.txt', `${base}/ghcnd-inventory.txt`), cachedFile('ghcnd-stations.txt', `${base}/ghcnd-stations.txt`)]);
  const found = {};
  for (const line of (await fs.readFile(inv, 'utf8')).split('\n')) {
    if (line.slice(31, 35) !== 'PRCP') continue;
    const lat = Number(line.slice(12, 20));
    const lon = Number(line.slice(21, 30));
    if (!inBox(b, lat, lon)) continue;
    const first = line.slice(36, 40);
    const last = line.slice(41, 45);
    found[line.slice(0, 11)] = { id: line.slice(0, 11), name: null, lat, lon,
      record: { variable: 'daily precipitation', start: `${first}-01-01`, end: `${last}-12-31`, years: Number(last) - Number(first) + 1 } };
  }
  if (Object.keys(found).length) {
    for (const line of (await fs.readFile(sta, 'utf8')).split('\n')) {
      const s = found[line.slice(0, 11)];
      if (s) s.name = `${line.slice(41, 71).trim()}${line.slice(38, 40).trim() ? `, ${line.slice(38, 40).trim()}` : ''}`;
    }
  }
  return Object.values(found);
}

let snotel = null;
async function snowSites(b) {
  snotel ??= await getJson('https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=*:*:SNTL&returnForecastPointMetadata=false&returnReservoirMetadata=false&returnStationElements=false');
  return snotel.filter((s) => inBox(b, s.latitude, s.longitude)).map((s) => ({
    id: s.stationTriplet, name: s.name, lat: s.latitude, lon: s.longitude, elevation_ft: s.elevation,
    record: { variable: 'daily SWE', start: (s.beginDate || '').slice(0, 10), end: null, years: years(s.beginDate, new Date().toISOString()) },
  }));
}

async function waterQualitySites(b) {
  const url = `https://www.waterqualitydata.us/data/Station/search?${new URLSearchParams({ bBox: `${b.west},${b.south},${b.east},${b.north}`, mimeType: 'geojson', zip: 'no' })}`;
  const d = await getJson(url);
  return (d.features || []).map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    return { id: p.MonitoringLocationIdentifier, name: p.MonitoringLocationName, lat, lon, kind: p.ResolvedMonitoringLocationTypeName || p.MonitoringLocationTypeName,
      provider: p.ProviderName, samples: Number(p.activityCount) || 0, results: Number(p.resultCount) || 0, record: null };
  });
}

/**
 * The search area: bbox, point + radius, or the study's area. A study area is searched
 * with at least STUDY_MIN_RADIUS_KM around its center (or radius_km), since the right
 * gage or station often lies just outside a small study box; study.bbox marks it.
 */
async function resolveArea({ bbox, point, radius_km, projectPath }) {
  let b = null;
  let center = null;
  let study = null;
  let radius = Number(radius_km) || 5;
  if (Array.isArray(bbox) && bbox.length === 4) b = { west: +bbox[0], south: +bbox[1], east: +bbox[2], north: +bbox[3] };
  else if (bbox && typeof bbox === 'object') b = { west: +bbox.west, south: +bbox.south, east: +bbox.east, north: +bbox.north };
  else if (Array.isArray(point) && point.length === 2) center = { lon: +point[0], lat: +point[1] };
  else if (projectPath) {
    const brief = await readBrief(projectPath);
    const area = brief.scope?.studyArea || brief.studyArea || {};
    const sp = brief.spatial;
    const sb = area.bbox || (sp ? { west: sp.lon_min, south: sp.lat_min, east: sp.lon_max, north: sp.lat_max } : null);
    if (sb) {
      study = { ...sb };
      center = { lat: (sb.south + sb.north) / 2, lon: (sb.west + sb.east) / 2 };
      const half = Math.max((sb.north - sb.south) * 111.2, (sb.east - sb.west) * 111.2 * Math.cos(center.lat * Math.PI / 180)) / 2;
      radius = Math.max(Number(radius_km) || 0, STUDY_MIN_RADIUS_KM, half);
    } else if (area.lat != null && area.lon != null) {
      center = { lat: +area.lat, lon: +area.lon };
      study = { point: [center.lon, center.lat] };
      radius = Math.max(Number(radius_km) || 0, STUDY_MIN_RADIUS_KM);
    }
  }
  if (center) {
    const r = radius;
    const dLat = r / 111.2;
    const dLon = r / (111.2 * Math.max(Math.cos(center.lat * Math.PI / 180), 0.05));
    b = { west: center.lon - dLon, south: center.lat - dLat, east: center.lon + dLon, north: center.lat + dLat };
  }
  if (!b || ![b.west, b.south, b.east, b.north].every(Number.isFinite)) {
    throw new Error('Give bbox [west, south, east, north], point [lon, lat] with radius_km, or a project whose scope has an area');
  }
  if (!(b.west < b.east && b.south < b.north)) throw new Error('bbox must have west < east and south < north');
  if (b.east - b.west > MAX_SPAN_DEG || b.north - b.south > MAX_SPAN_DEG) throw new Error(`The area is larger than ${MAX_SPAN_DEG}° on a side; search a smaller one`);
  const round = (x) => Math.round(x * 1e4) / 1e4;
  return { bbox: { west: round(b.west), south: round(b.south), east: round(b.east), north: round(b.north) }, center, study };
}

const FINDERS = {
  ...Object.fromEntries(Object.keys(USGS_TYPES).map((t) => [t, { network: 'USGS', run: (b) => usgsSites(t, b) }])),
  tide: { network: 'NOAA CO-OPS', run: tideSites },
  weather: { network: 'GHCN-Daily', run: weatherSites },
  snow: { network: 'NRCS SNOTEL', run: snowSites },
  water_quality: { network: 'Water Quality Portal', run: waterQualitySites },
};

/**
 * Sites of each type in the area, longest record (or most samples) first.
 * @returns {{area, types: {[type]: {network, total, shown, sites} | {error}}, next}}
 */
export async function findSites({ projectPath, types, bbox, point, radius_km, min_years = 0, limit = 10 } = {}) {
  const area = await resolveArea({ bbox, point, radius_km, projectPath });
  const wanted = (types?.length ? types : ['stream', 'well', 'tide', 'weather']).filter((t) => FINDERS[t]);
  if (!wanted.length) throw new Error(`types must be among ${SITE_TYPES.join(', ')}`);
  const center = area.center || { lat: (area.bbox.south + area.bbox.north) / 2, lon: (area.bbox.west + area.bbox.east) / 2 };
  const out = {};
  await Promise.all(wanted.map(async (t) => {
    try {
      const all = (await FINDERS[t].run(area.bbox))
        .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
        .map((s) => ({ ...s, distance_km: distanceKm(center, s), ...(area.study?.west != null ? { in_study_area: inBox(area.study, s.lat, s.lon) } : {}) }))
        .filter((s) => !min_years || (s.record?.years ?? 0) >= min_years)
        .sort((a, b) => (b.record?.years ?? -1) - (a.record?.years ?? -1) || (b.results ?? 0) - (a.results ?? 0) || a.distance_km - b.distance_km);
      out[t] = { network: FINDERS[t].network, total: all.length, shown: Math.min(all.length, limit), sites: all.slice(0, limit) };
    } catch (e) {
      out[t] = { network: FINDERS[t].network, error: e.message };
    }
  }));
  return {
    area: area.bbox, ...(area.study ? { study_area: area.study, searched_km_around_study: Math.round(distanceKm(center, { lat: area.bbox.north, lon: center.lon })) } : {}),
    types: out,
    next: 'Set the study site with set_scope (site for a USGS gage or well, or stations for several); widen the area or lower min_years when a type has no site.',
  };
}
