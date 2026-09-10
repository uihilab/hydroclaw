/**
 * server/pollers/usgsSiteDiscovery.js
 * ──────────────────────────────────────
 * Real, dynamically-discovered USGS site rosters — replaces a small
 * hand-picked list of ~10 site IDs with an actual query against USGS's own
 * site registry (waterservices.usgs.gov/nwis/site), so the Surface Water and
 * Groundwater verticals reflect genuinely active, currently-reporting
 * stations across the whole country instead of a handful of examples.
 *
 * USGS's site-search `bBox` parameter is capped to a ~1.1° box (roughly
 * 75 miles), so a single nationwide bbox query isn't possible — this queries
 * per-state instead (51 requests) and merges the results. That only needs to
 * run once a day (site rosters don't meaningfully change minute to minute),
 * so it's cached in memory with a 24h TTL, entirely decoupled from the much
 * more frequent 15-minute data-poll cadence in pollerWorker.js.
 */
const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA',
  'ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK',
  'OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY',
];

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const _cache = new Map(); // key: `${parameterCd}|${siteType}|${maxPerState}` -> { sites, cachedAt }

async function discoverSitesForState(stateCd, parameterCd, siteType) {
  const url = `https://waterservices.usgs.gov/nwis/site/?format=rdb&stateCd=${stateCd}&parameterCd=${parameterCd}&siteStatus=active&hasDataTypeCd=iv&siteType=${siteType}`;
  try {
    const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0 (hydrology research platform)' } });
    if (!resp.ok) return [];
    const text = await resp.text();
    const lines = text.split('\n').filter(l => l && !l.startsWith('#'));
    if (lines.length < 3) return []; // header + type-def rows only, no data
    const header = lines[0].split('\t');
    const siteIdx = header.indexOf('site_no');
    if (siteIdx < 0) return [];
    return lines.slice(2).map(l => l.split('\t')[siteIdx]).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * @param {string} parameterCd USGS parameter code (00060 = streamflow, 72019 = depth to water)
 * @param {string} siteType USGS site type (ST = stream, GW = groundwater well)
 * @param {{maxPerState?: number}} opts cap per state so the merged roster stays a sane size for a map
 * @returns {Promise<string[]>} deduplicated USGS site numbers
 */
export async function discoverActiveSites(parameterCd, siteType, { maxPerState = 4 } = {}) {
  const key = `${parameterCd}|${siteType}|${maxPerState}`;
  const cached = _cache.get(key);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) return cached.sites;

  const perState = await Promise.all(
    US_STATES.map(st => discoverSitesForState(st, parameterCd, siteType).then(sites => sites.slice(0, maxPerState)))
  );
  const sites = [...new Set(perState.flat())];
  _cache.set(key, { sites, cachedAt: Date.now() });
  console.log(`[usgsSiteDiscovery] discovered ${sites.length} active sites for parameterCd=${parameterCd} siteType=${siteType}`);
  return sites;
}
