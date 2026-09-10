/**
 * server/pollers/snotelDiscovery.js
 * ────────────────────────────────────
 * Real, dynamically-discovered NRCS SNOTEL station roster — replaces a
 * hand-picked list of 10 stations with an actual query against USDA's own
 * AWDB station registry.
 *
 * The AWDB REST API's `networkCds`/`stateCds` query params were verified
 * live to NOT actually filter the response (every state returned the same
 * unfiltered 4394-station total, including non-SNOTEL networks like SCAN) —
 * so this fetches the full active-station list once and filters client-side
 * by the real `networkCode`/`stateCode` fields on each record, which are
 * accurate. Cached 24h since station rosters don't change minute to minute.
 * SNOTEL is a real mountain-west/Alaska network — it has no stations east of
 * the Rockies because there's no comparable snowpack there, not because of
 * missing coverage effort.
 */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let _cache = null; // { stations, cachedAt }

async function fetchAllStations() {
  const resp = await fetch('https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?activeOnly=true', {
    headers: { 'User-Agent': 'HydroClaw/1.0 (hydrology research platform)' },
  });
  if (!resp.ok) throw new Error(`AWDB stations API returned HTTP ${resp.status}`);
  return resp.json();
}

/**
 * @param {{ maxPerState?: number }} opts cap per state so the roster stays a sane map/poll size
 * @returns {Promise<{ stationTriplet: string, name: string, stateCode: string }[]>}
 */
export async function discoverSnotelStations({ maxPerState = 12 } = {}) {
  if (_cache && Date.now() - _cache.cachedAt < CACHE_TTL_MS) return _cache.stations;

  const all = await fetchAllStations();
  const sntl = all.filter(s => s.networkCode === 'SNTL');

  const byState = {};
  for (const s of sntl) {
    (byState[s.stateCode] ||= []).push(s);
  }
  const stations = Object.values(byState)
    .flatMap(list => list.slice(0, maxPerState))
    .map(s => ({ stationTriplet: s.stationTriplet, name: s.name, stateCode: s.stateCode }));

  _cache = { stations, cachedAt: Date.now() };
  console.log(`[snotelDiscovery] discovered ${stations.length} active SNOTEL stations across ${Object.keys(byState).length} states/provinces`);
  return stations;
}
