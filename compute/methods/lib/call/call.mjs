// HydroClaw generic method caller (HydroLang). Every HydroLang analysis function takes
// { params, args, data }, so one caller covers all of them. Spec:
// { "function": "stats.MK" (under hydro.analyze), "data": ref | {name: ref}, "params": {..}, "args": {..},
//   "result": "record" | "series", "name": "<output>" }
// Refs as in call.py: "$values:<key>[:<column>]", "$series:<key>[:<column>]", "$dates:<key>", "$param:<name>".
// Only functions listed in the library run here, and each was checked against a reference package.
import fs from 'fs';
const SPEC = JSON.parse(__SPEC_STR__);
const p = inputs();
const tables = {};

function table(key) {
  if (tables[key]) return tables[key];
  const file = p[key];
  if (!file) fail(`input '${key}' is missing; this method reads it`);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { fail(`cannot read input '${key}' (${file}): ${e.message}`); }
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
  const rows = lines.slice(1).map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '').trim()));
  const cols = Object.fromEntries(head.map((h, i) => [h, rows.map((r) => r[i])]));
  const dateCol = head.find((h) => ['date', 'datetime', 'time', 'timestamp'].includes(h.toLowerCase())) || null;
  return (tables[key] = { head, cols, dateCol });
}

function column(key, col) {
  const t = table(key);
  col = col || p[`${key}_column`] || p.column;
  // the call spec's default column is absent: the plan names the file's own column
  if (col && !t.head.includes(col) && t.head.includes(p[`${key}_column`])) col = p[`${key}_column`];
  const numeric = (h) => t.cols[h].every((c) => c === '' || c === 'NA' || Number.isFinite(Number(c)));
  if (col && !t.head.includes(col)) fail(`input '${key}' has no column '${col}' (columns: ${t.head.join(', ')})`);
  if (!col) {
    const num = valueColumns(t.head.filter((h) => h !== t.dateCol && numeric(h)), t.cols);
    if (num.length !== 1) fail(`input '${key}' has ${num.length} numeric columns (${num.join(', ')}); give the column to use as '${key}_column'`);
    col = num[0];
  }
  return { name: col, v: t.cols[col].map((c) => (c === '' || c === 'NA' ? NaN : Number(c))) };
}

const MISSING = Symbol('missing');
function resolve(ref) {
  if (Array.isArray(ref)) return ref.map(resolve);
  if (ref && typeof ref === 'object') return Object.fromEntries(Object.entries(ref).map(([k, r]) => [k, resolve(r)]).filter(([, v]) => v !== MISSING));
  if (typeof ref !== 'string' || !ref.startsWith('$')) return ref;
  const [kind, key, col] = ref.slice(1).split(':');
  if (kind === 'param') return p[key] ?? MISSING;
  if (kind === 'dates') { const t = table(key); return t.cols[t.dateCol]; }
  const s = column(key, col);
  if (kind === 'series') return s.v;
  if (kind === 'values') { const v = s.v.filter(Number.isFinite); if (!v.length) fail(`input '${key}' has no values`); return v; }
  fail(`unknown reference ${ref}`);
}

const H = await hydrolang();
const fn = SPEC.function.split('.').reduce((o, k) => (o ? o[k] : undefined), H.analyze);
if (typeof fn !== 'function') fail(`HydroLang has no analyze.${SPEC.function}`);
let res;
try {
  res = await fn({ params: resolve(SPEC.params || {}), args: resolve(SPEC.args || {}), data: resolve(SPEC.data) });
} catch (e) { fail(`hydro.analyze.${SPEC.function} failed: ${e.name}: ${e.message}`); }
const name = SPEC.name || 'result';
if (SPEC.result === 'series') {
  const ref = typeof SPEC.data === 'string' ? SPEC.data : Object.values(SPEC.data).find((r) => typeof r === 'string' && r.startsWith('$'));
  const [, key, col] = ref.split(':');
  const t = table(key); const s = column(key, col);
  const vals = (Array.isArray(res) ? res : res?.data || []).map(Number);
  const keep = vals.length === s.v.filter(Number.isFinite).length && vals.length !== s.v.length ? s.v.map(Number.isFinite) : s.v.map(() => true);
  const idx = keep.flatMap((k, i) => (k ? [i] : []));
  if (vals.length !== idx.length) fail(`hydro.analyze.${SPEC.function} returned ${vals.length} values for ${idx.length} inputs`);
  const lines = [`${t.dateCol || 'index'},${s.name},${name}`].concat(idx.map((i, j) => `${t.dateCol ? t.cols[t.dateCol][i] : i},${s.v[i]},${vals[j]}`));
  const file = out(`${name}.csv`); fs.writeFileSync(file, lines.join('\n') + '\n');
  complete({ output_file: file, rows: idx.length, function: `hydrolang.analyze.${SPEC.function}` });
}
const rec = res && typeof res === 'object' && !Array.isArray(res) ? res : { [name]: res };
const file = out(`${name}.json`); fs.writeFileSync(file, JSON.stringify(rec, null, 1));
complete({ ...Object.fromEntries(Object.entries(rec).filter(([, v]) => v === null || ['number', 'string', 'boolean'].includes(typeof v))), output_file: file, function: `hydrolang.analyze.${SPEC.function}` });
