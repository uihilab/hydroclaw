// compute/skills/_shared/hydroclaw.mjs
// Helpers for method scripts run by hydro-run-node: inputs(), out(name),
// emit(fields), complete(result), fail(message), writeJson(path, value),
// and hydrolang() — the vendored HydroLang library (hydrolang/hydro.js).
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function emit(fields) {
  process.stdout.write(`${JSON.stringify(fields)}\n`);
}

export function fail(message) {
  emit({ type: 'error', message: String(message) });
  process.exit(1);
}

export function complete(result = {}) {
  emit({ ...result, type: 'complete' });
  process.exit(0);
}

export function inputs() {
  let p;
  try {
    p = JSON.parse(process.env.HYDROCLAW_INPUTS || process.env.SKILL_PARAM_INPUTS || '{}');
  } catch {
    return fail('inputs must be a JSON object');
  }
  // A study scope gives bbox as {west, south, east, north}; method scripts read [w, s, e, n].
  const b = p?.bbox;
  if (b && typeof b === 'object' && !Array.isArray(b)) {
    const keys = [['west', 'south', 'east', 'north'], ['minx', 'miny', 'maxx', 'maxy'], ['xmin', 'ymin', 'xmax', 'ymax']].find((k) => k.every((x) => x in b));
    if (!keys) return fail(`bbox must be [west, south, east, north] or have west/south/east/north keys, got ${JSON.stringify(b)}`);
    p.bbox = keys.map((k) => Number(b[k]));
  }
  return p;
}

export function out(name) {
  const dir = process.env.HYDROCLAW_OUTPUT_DIR || 'Analysis/outputs';
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

export async function writeJson(file, value) {
  await fs.promises.writeFile(file, JSON.stringify(value, null, 2));
}

let _hydro;
export async function hydrolang() {
  if (!_hydro) {
    const { default: Hydrolang } = await import(pathToFileURL(path.join(REPO_ROOT, 'hydrolang', 'hydro.js')).href);
    _hydro = new Hydrolang({ includeVisuals: false, cache: false });
  }
  return _hydro;
}


/** Which numeric columns can hold a series' values: not year/date/id-like by name and not 0/1 flags. cols[c] is a
 * column's values (strings). Unchanged when none remain. */
export function valueColumns(names, cols) {
  if (names.length <= 1) return names;
  const meta = /(^|[_ ])(water_?year|year|yr|wy|month|day|doy|date|datetime|time|hour|minute|id|site|site_no|station|lat|lon|latitude|longitude|code|qualifier)$/i;
  const keep = names.filter((c) => {
    if (meta.test(c)) return false;
    const v = (cols[c] || []).filter((x) => x !== '' && x !== 'NA').map(Number);
    return !(v.length && v.every((x) => x === 0 || x === 1));
  });
  return keep.length ? keep : names;
}
