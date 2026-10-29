/**
 * Score an experiment run: compare the table a run produced with the
 * published reference table, cell by cell.
 *
 * Rows are matched on the task's key columns (case-insensitive). A numeric
 * cell passes when |value − reference| ≤ max(rel·|reference|, abs); defaults
 * rel 1 %, abs 1e-3 (values that the paper rounds to 4 decimals). Columns in
 * `exact` must match as text, columns in `dates` must match to the day.
 * If the expected output file is missing, the project is searched for any CSV
 * carrying the key columns, and the best-scoring one is used (located: search).
 * reference.filter restricts the reference to the rows the task asks for.
 */
import fs from 'fs/promises';
import path from 'path';

const DEFAULT_TOL = { rel: 0.01, abs: 1e-3 };
const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', '.agents', '.gemini', '.cursor', 'cache']);

export function parseCsv(text, delimiter = null) {
  // Delimiter: given, or ';' / tab when the header has no comma (e.g. CAMELS attribute files).
  const nl = text.search(/\r?\n/);
  const head = nl < 0 ? text : text.slice(0, nl);
  const sep = delimiter || (head.includes(',') ? ',' : head.includes(';') ? ';' : head.includes('\t') ? '\t' : ',');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  const [header = [], ...body] = rows;
  const cols = header.map((h) => h.trim());
  return { columns: cols, rows: body.map((r) => Object.fromEntries(cols.map((c, j) => [c, (r[j] ?? '').trim()]))) };
}

// Keys compare case-insensitively; numeric ids ignore leading zeros (USGS and CAMELS gauge ids).
const norm = (v) => { const t = String(v ?? '').trim().toLowerCase(); return /^\d+$/.test(t) ? String(Number(t)) : t; };
const keyOf = (row, keys) => keys.map((k) => norm(row[k])).join('|');
const globMatch = (pattern, name) => new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name);

function tolFor(col, reference) {
  const t = reference.tolerance || {};
  if (t[col]) return { ...DEFAULT_TOL, ...t[col] };
  const hit = Object.keys(t).find((p) => p.includes('*') && globMatch(p, col));
  return hit ? { ...DEFAULT_TOL, ...t[hit] } : DEFAULT_TOL;
}

/** Compare two parsed tables → {cells, passed, fraction, maxRelErr, missingRows, mismatches}. */
export function compareTables(produced, ref, reference) {
  const keys = reference.keys;
  const exact = new Set(reference.exact || []);
  const dates = new Set(reference.dates || []);
  // reference.filter {column: value} keeps only the reference rows the task asks for.
  const filter = Object.entries(reference.filter || {});
  const refRows = ref.rows.filter((r) => filter.every(([k, v]) => (Array.isArray(v) ? v.some((x) => norm(x) === norm(r[k])) : norm(r[k]) === norm(v))));
  const byKey = new Map(produced.rows.map((r) => [keyOf(r, keys), r]));
  const valueCols = ref.columns.filter((c) => !keys.includes(c));
  let cells = 0, passed = 0, maxRelErr = 0, missingRows = 0;
  const mismatches = [];
  for (const r of refRows) {
    const got = byKey.get(keyOf(r, keys));
    if (!got) {
      missingRows += 1;
      cells += valueCols.filter((c) => r[c] !== '').length;
      continue;
    }
    for (const c of valueCols) {
      const want = r[c];
      if (want === '') continue;
      cells += 1;
      const have = got[c];
      let ok;
      if (exact.has(c)) ok = norm(have) === norm(want);
      else if (dates.has(c)) ok = String(have || '').slice(0, 10) === String(want).slice(0, 10);
      else {
        const a = Number(have), b = Number(want);
        if (!Number.isFinite(b)) ok = norm(have) === norm(want);
        else if (!Number.isFinite(a)) ok = false;
        else {
          const { rel, abs } = tolFor(c, reference);
          const err = Math.abs(a - b);
          ok = err <= Math.max(rel * Math.abs(b), abs);
          if (b !== 0) maxRelErr = Math.max(maxRelErr, err / Math.abs(b));
        }
      }
      if (ok) passed += 1;
      else if (mismatches.length < 12) mismatches.push({ key: keyOf(r, keys), column: c, expected: want, got: have ?? null });
    }
  }
  return { cells, passed, fraction: cells ? passed / cells : 0, maxRelErr, missingRows, mismatches };
}

async function csvFiles(dir, depth = 0, out = []) {
  if (depth > 6) return out;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await csvFiles(full, depth + 1, out); }
    else if (e.name.toLowerCase().endsWith('.csv')) out.push(full);
  }
  return out;
}

/** Score one run's project against the task's reference table. */
export async function scoreRun(task, projectPath, refPath) {
  const ref = parseCsv(await fs.readFile(refPath, 'utf8'), task.reference.delimiter || null);
  // A task over a list of sites is scored on those sites only.
  if (task.sites?.length && task.reference.siteKey) task.reference.filter = { ...(task.reference.filter || {}), [task.reference.siteKey]: task.sites };
  const expected = path.join(projectPath, task.output.file);
  const exists = await fs.access(expected).then(() => true).catch(() => false);
  const candidates = exists ? [expected] : await csvFiles(projectPath);
  let best = null;
  for (const file of candidates) {
    const produced = parseCsv(await fs.readFile(file, 'utf8').catch(() => ''));
    if (!task.reference.keys.every((k) => produced.columns.includes(k))) continue;
    const s = compareTables(produced, ref, task.reference);
    if (!best || s.fraction > best.fraction) best = { ...s, file: path.relative(projectPath, file) };
  }
  if (!best) return { found: false, located: null, cells: 0, passed: 0, fraction: 0, maxRelErr: null, missingRows: ref.rows.length, mismatches: [] };
  return { found: true, located: exists ? 'expected' : 'search', ...best };
}
