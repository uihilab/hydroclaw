/**
 * server/pollers/eccHydrometricDiscovery.js
 * ─────────────────────────────────────────────
 * Real, dynamically-discovered Environment and Climate Change Canada (ECCC)
 * real-time hydrometric stations — a genuine second country for the Surface
 * Water vertical (not just a smarter US-only search). Verified live before
 * writing this: `hydrometric-stations` gives the roster (with REAL_TIME and
 * province filters that work as plain exact-match query params), and
 * `hydrometric-realtime` gives readings — but only filterable by ONE
 * `STATION_NUMBER` per request (its CQL/`filter=` IN-list support returned
 * empty results when tested), unlike USGS's comma-separated multi-site query.
 * So station discovery is one cached roster fetch per province, and reading
 * the actual values (in normalizers.js) is N parallel single-station calls.
 */
const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'];
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let _cache = null; // { stations, cachedAt }

async function discoverForProvince(prov, maxPerProvince) {
  const url = `https://api.weather.gc.ca/collections/hydrometric-stations/items?f=json&REAL_TIME=1&PROV_TERR_STATE_LOC=${prov}&limit=${maxPerProvince}`;
  try {
    const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0 (hydrology research platform)' } });
    if (!resp.ok) return [];
    const json = await resp.json();
    return (json.features || []).map(f => ({
      stationNumber: f.properties.STATION_NUMBER,
      name: f.properties.STATION_NAME,
      province: f.properties.PROV_TERR_STATE_LOC,
      lat: f.geometry?.coordinates?.[1] ?? null,
      lon: f.geometry?.coordinates?.[0] ?? null,
    })).filter(s => s.lat != null && s.lon != null);
  } catch {
    return [];
  }
}

/**
 * @param {{maxPerProvince?: number}} opts
 * @returns {Promise<{stationNumber, name, province, lat, lon}[]>}
 */
export async function discoverEccStations({ maxPerProvince = 4 } = {}) {
  if (_cache && Date.now() - _cache.cachedAt < CACHE_TTL_MS) return _cache.stations;

  const perProvince = await Promise.all(PROVINCES.map(p => discoverForProvince(p, maxPerProvince)));
  const stations = perProvince.flat();
  _cache = { stations, cachedAt: Date.now() };
  console.log(`[eccHydrometricDiscovery] discovered ${stations.length} active real-time stations across ${PROVINCES.length} provinces/territories`);
  return stations;
}

/** Latest reading for one station — ECCC's API only supports single-station filtering. */
export async function fetchEccLatestReading(stationNumber) {
  const url = `https://api.weather.gc.ca/collections/hydrometric-realtime/items?f=json&STATION_NUMBER=${encodeURIComponent(stationNumber)}&limit=1&sortby=-DATETIME`;
  try {
    const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0 (hydrology research platform)' } });
    if (!resp.ok) return null;
    const json = await resp.json();
    const props = json.features?.[0]?.properties;
    if (!props) return null;
    return { datetime: props.DATETIME, dischargeCms: props.DISCHARGE, levelM: props.LEVEL };
  } catch {
    return null;
  }
}
