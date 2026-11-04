/**
 * server/utils/coverage.js
 * ────────────────────────
 * Where and when a catalog dataset has data, as boxes and years, so the
 * planner leaves out data that cannot serve a study and find_data can say
 * what does. A dataset may state it (extent: {boxes: [[w,s,e,n], …], start,
 * end}); otherwise it is read from its coverage text ("Conterminous United
 * States", "1981–present"). Text that names no known region or year gives
 * null: unknown coverage is never a reason to leave data out.
 */
import { parseType } from './graph.js';

const CONUS = [-125, 24, -66, 50];
const ALASKA = [-180, 51, -129, 72];
const HAWAII = [-161, 18.5, -154, 22.5];
const CARIBBEAN = [-68, 17.5, -64.5, 18.7];
const PACIFIC_TERR = [144, 13, 146.5, 21];
const SAMOA = [-171.5, -14.6, -168, -11];
const US = [CONUS, ALASKA, HAWAII, CARIBBEAN, PACIFIC_TERR, SAMOA];
const WORLD = [[-180, -90, 180, 90]];

// First match wins: global before the U.S., narrow regions before wide ones.
const REGIONS = [
  [/global|worldwide|index regions|open ocean/i, WORLD],
  [/california/i, [[-124.6, 32.4, -114, 42.1]]],
  [/pacific northwest/i, [[-125, 35, -104, 49.5]]],
  [/western u\.?s\.? and alaska/i, [[-125, 31, -100, 49.5], ALASKA]],
  [/north america/i, [[-180, 14, -52, 84], HAWAII, CARIBBEAN]],
  [/conus and contributing/i, [[-126, 24, -65, 53]]],
  [/conus|conterminous/i, [CONUS]],
  [/americas/i, [[-170, -56, -30, 72]]],
  [/north atlantic and northeast pacific/i, [[-110, 0, 0, 70], [-180, 0, -75, 40]]],
  [/north atlantic/i, [[-100, 0, 20, 70]]],
  [/north pacific/i, [[120, 20, 180, 66], [-180, 20, -100, 66]]],
  [/50°s\D+50°n/i, [[-180, -50, 180, 50]]],
  [/\bu\.?\s?s\.?\b|united states|usgs/i, US],
];

const THIS_YEAR = new Date().getFullYear();

/** Boxes [[w,s,e,n], …] the dataset covers, or null when its coverage is not stated. */
export function datasetBoxes(ds, aliases = {}) {
  if (ds.extent?.boxes) return ds.extent.boxes;
  if (ds.extent?.bbox) return [ds.extent.bbox];
  // A climate index (PDO, AMO) or a global product describes a region but serves a study anywhere.
  const types = Object.values(ds.produces || {}).map((x) => parseType(x, aliases)).filter(Boolean);
  if (types.length && types.every((t) => t.role === 'index' || t.space === 'global')) return WORLD;
  const text = ds.coverage?.space || '';
  for (const [re, boxes] of REGIONS) if (re.test(text)) return boxes;
  return null;
}

/** True when every product is static or a climatology: no record period to check. */
function timeless(ds, aliases) {
  const times = Object.values(ds.produces || {}).map((s) => parseType(s, aliases)?.time).filter(Boolean);
  return times.length > 0 && times.every((t) => t === 'static' || t.startsWith('clim'));
}

/** Years of record {start, end} (end null = to the present), or null when unknown. */
export function datasetYears(ds, aliases = {}) {
  if (ds.extent?.start || ds.extent?.end) return { start: ds.extent.start ?? null, end: ds.extent.end ?? null };
  if (timeless(ds, aliases)) return null;
  const text = ds.coverage?.time || '';
  if (/^\s*static|climatolog|any period/i.test(text)) return null;
  const years = [...text.matchAll(/(late |early )?\b(1[6-9]\d|20\d|21\d)(\d|0s)\b/g)].map((m) => {
    const decade = m[3] === '0s';
    const y = Number(m[2] + (decade ? '0' : m[3]));
    return decade && m[1] === 'late ' ? y + 5 : y;
  });
  if (!years.length) return null;
  const present = /present|to date/i.test(text);
  return { start: years[0], end: present ? null : years.length > 1 ? years[years.length - 1] : null };
}

const overlaps = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * Does the dataset cover the study's place and period?
 * → { area: true|false|null, period: 'full'|'partial'|'none'|null, years, note }
 * null = not known (no place or period set, or coverage not stated).
 */
export function coverageFor(ds, scope, aliases = {}) {
  const boxes = datasetBoxes(ds, aliases);
  let area = null;
  if (boxes) {
    const b = scope.bbox;
    const at = b ? [b.west, b.south, b.east, b.north] : scope.lat != null && scope.lon != null ? [scope.lon, scope.lat, scope.lon, scope.lat] : null;
    if (at) area = boxes.some((box) => overlaps(box, at));
  }
  const years = datasetYears(ds, aliases);
  let period = null;
  const p0 = scope.period?.start ? Number(scope.period.start.slice(0, 4)) : null;
  const p1 = scope.period?.end ? Number(scope.period.end.slice(0, 4)) : null;
  if (years && (p0 || p1)) {
    const d0 = years.start ?? -Infinity;
    const d1 = years.end ?? THIS_YEAR;
    const s = p0 ?? -Infinity;
    const e = p1 ?? THIS_YEAR;
    period = e < d0 || s > d1 ? 'none' : s >= d0 && e <= d1 ? 'full' : 'partial';
  }
  const span = years ? `${years.start ?? '?'}–${years.end ?? 'present'}` : null;
  const note = area === false ? `outside its coverage (${ds.coverage?.space})`
    : period === 'none' ? `no record in the study period (record ${span})`
      : period === 'partial' ? `record ${span} covers part of the study period` : null;
  return { area, period, years: span, note };
}

/** Datasets that cannot serve the study: outside its area, or no record in its period. */
export function uncovered(datasets, scope, aliases = {}) {
  const out = [];
  for (const ds of datasets) {
    const c = coverageFor(ds, scope, aliases);
    if (c.area === false || c.period === 'none') out.push({ id: ds.id, note: c.note });
  }
  return out;
}
