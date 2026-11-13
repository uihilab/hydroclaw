#!/usr/bin/env node
// Export a study as a worked example under examples/: its plans, run records, scripts, results
// (Analysis/), and dataset requests (Data/*/dataset.json), without the downloaded data, agent
// instruction templates, or caches. Local paths are replaced (`.` the study folder, `<hydroclaw>`
// this checkout, `~` the home folder) and a README is written from the study's own records.
//   node scripts/export-example.mjs <study folder> <example name> [--title "..."] [--note "..."]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const [studyArg, name] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!studyArg || !name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
  console.error('usage: node scripts/export-example.mjs <study folder> <example-name (lowercase, hyphens)> [--title ".."] [--note ".."]');
  process.exit(1);
}
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const study = path.resolve(studyArg);
const dest = path.join(repo, 'examples', name);
const MAX_FILE = 5 * 1024 * 1024;
const SKIP_TOP = new Set(['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.agents', '.claude', '.cursor', '.gemini', 'cache', 'node_modules', '.venv', '.git', '.pipeline']);
const SKIP_HC = new Set(['cache', 'graph']);
const TEXT = /\.(json|jsonl|md|txt|csv|py|r|R|js|mjs|yaml|yml|toml|log|tex|bib)$/;

// Every spelling of a local path that can appear in a record: plain, forward slashes, JSON-escaped.
const spellings = (p, to) => {
  const back = p.replace(/\//g, '\\');
  const fwd = p.replace(/\\/g, '/');
  return [[back.replace(/\\/g, '\\\\'), to], [back, to], [fwd, to]];
};
const home = os.homedir();
const REPLACE = [...spellings(study, '.'), ...spellings(repo, '<hydroclaw>'), ...spellings(home, '~')];
const scrub = (text) => {
  let s = text;
  for (const [from, to] of REPLACE) s = s.split(from).join(to);
  // Drive-letter case differs between tools (c:\ vs C:\).
  for (const [from, to] of REPLACE) if (/^[A-Za-z]:/.test(from)) s = s.split(from[0].toLowerCase() + from.slice(1)).join(to);
  return s;
};

const copied = [];
const skipped = [];
function copyTree(src, dst, rel = '') {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && SKIP_TOP.has(e.name)) continue;
    if (rel === '.hydroclaw' && SKIP_HC.has(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { copyTree(s, d, r); continue; }
    // Downloaded data stay out: each request's dataset.json lets HydroClaw fetch it again.
    if (r.startsWith('Data/') && e.name !== 'dataset.json') { skipped.push(r); continue; }
    const size = fs.statSync(s).size;
    if (size > MAX_FILE) { skipped.push(`${r} (${(size / 1048576).toFixed(1)} MB)`); continue; }
    fs.mkdirSync(path.dirname(d), { recursive: true });
    if (TEXT.test(e.name)) fs.writeFileSync(d, scrub(fs.readFileSync(s, 'utf8')));
    else fs.copyFileSync(s, d);
    copied.push(r);
  }
}

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
copyTree(study, dest);

// ── README from the study's records ─────────────────────────────────────────
const brief = readJson(path.join(study, 'workflow_brief.json')) || {};
const scope = brief.scope || {};
const area = scope.studyArea || {};
const questions = readJson(path.join(study, '.hydroclaw', 'questions.json'))?.questions || [];
const pipeDir = path.join(study, '.hydroclaw', 'pipelines');
const pipelines = fs.existsSync(pipeDir) ? fs.readdirSync(pipeDir).filter((f) => f.endsWith('.json'))
  .map((f) => readJson(path.join(pipeDir, f))).filter(Boolean).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))) : [];
const last = pipelines[pipelines.length - 1];
const figures = copied.filter((f) => f.startsWith('Analysis/') && /\.(png|svg|jpg)$/i.test(f));
const tables = copied.filter((f) => f.startsWith('Analysis/') && /\.csv$/i.test(f));
const datasets = copied.filter((f) => f.startsWith('Data/') && f.endsWith('dataset.json'))
  .map((f) => readJson(path.join(dest, f))).filter(Boolean);

const title = opt('--title') || brief.title || name;
const lines = [`# Example: ${title}`, ''];
if (brief.description) lines.push(brief.description, '');
if (opt('--note')) lines.push(opt('--note'), '');
const rows = [
  ['Study area', area.name || area.type],
  ['Site', [area.site, ...(area.sites || [])].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ')],
  ['Stations', (area.stations || []).join(', ')],
  ['Coordinates', area.lat != null ? `${area.lat}, ${area.lon}` : ''],
  ['Bounding box', area.bbox ? `${area.bbox.west}, ${area.bbox.south}, ${area.bbox.east}, ${area.bbox.north}` : ''],
  ['Period', scope.period ? `${scope.period.start} to ${scope.period.end}` : ''],
  ['Recipe', brief.recipe || brief.workflowId || ''],
].filter(([, v]) => v);
lines.push('| | |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${v} |`), '');
if (questions.length) {
  lines.push('## Questions', '');
  for (const q of questions) lines.push(`- **${q.id}**: ${q.text}`);
  lines.push('');
}
if (last) {
  const tasks = last.tasks || [];
  const count = (st) => tasks.filter((t) => t.status === st).length;
  lines.push('## Last run', '',
    `Pipeline \`${last.swarmId}\`, started ${String(last.startedAt).slice(0, 16).replace('T', ' ')} UTC: ${last.status}. ` +
    `${count('complete')} of ${tasks.length} steps complete${count('failed') ? `, ${count('failed')} failed` : ''}${count('skipped') ? `, ${count('skipped')} skipped` : ''}.`, '',
    '| Step | Skill | Status |', '|---|---|---|',
    ...tasks.map((t) => `| ${t.id} | ${t.skill || ''} | ${t.status}${t.status === 'failed' && t.error ? `: ${scrub(String(t.error)).replace(/\s+/g, ' ').replace(/\|/g, '/').slice(0, 140)}` : ''} |`), '');
}
// Headline numbers each step reported: its scalar fields, and one level into the result blocks
// skills commonly return (trend tests, slopes, fits, summaries).
const NESTED = /^(mann_kendall|modified_mann_kendall|sens?_slope|fit|summary|metrics|result|statistics|stats|estimate|estimates|parameters)$/;
const SKIP_KEY = /(file|path|dir|output|source|url|script|note|units|doy$|^type$|requested_|threshold|window|year_start|columns?_used|timestep|function|method_id|_version$|^(s|var_s|z|h|lat|lon)$|record_years|phase_method|percentile_kind|basemap|variance_factor|significant_lags)/i;
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : Number(v.toPrecision(4)).toString()) : String(v));
const headline = (out) => {
  const items = [];
  const take = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj || {})) {
      if (items.length >= 8 || SKIP_KEY.test(k)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) { if (!prefix && NESTED.test(k)) take(`${k}.`, v); continue; }
      if (Array.isArray(v)) { if (v.length && v.length <= 3 && v.every((x) => typeof x !== 'object')) items.push(`${prefix}${k} ${v.map(fmt).join('–')}`); continue; }
      if (typeof v === 'string' && v.length > 40) continue;
      if (v === null || v === '') continue;
      items.push(`${prefix}${k} ${fmt(v)}`);
    }
  };
  take('', out);
  return items.join('; ');
};
if (last) {
  const done = (last.tasks || []).filter((t) => t.status === 'complete' && t.output && typeof t.output === 'object');
  if (done.length) {
    lines.push('## Results', '', 'What each step reported, from `.hydroclaw/pipelines/`:', '', '| Step | Reported |', '|---|---|',
      ...done.map((t) => `| ${t.id} | ${scrub(headline(t.output)).replace(/\|/g, '/') || '(files only)'} |`), '');
  }
}
if (figures.length) {
  lines.push('## Figures', '');
  for (const f of figures) lines.push(`- [${f.replace(/^Analysis\//, '')}](${encodeURI(f)})`);
  lines.push('');
}
if (tables.length) {
  lines.push('## Tables', '');
  for (const f of tables.slice(0, 40)) lines.push(`- [${f.replace(/^Analysis\//, '')}](${encodeURI(f)})`);
  if (tables.length > 40) lines.push(`- and ${tables.length - 40} more under \`Analysis/\``);
  lines.push('');
}
if (datasets.length) {
  lines.push('## Data requests', '');
  for (const d of datasets) lines.push(`- ${[d.source, d.station || d.site || d.location, d.product, d.period ? `${d.period.start || ''}–${d.period.end || ''}` : ''].filter(Boolean).join(', ') || d.id || 'request'}`);
  lines.push('');
}
lines.push('## What the folder holds', '',
  '- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).',
  '- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.',
  '- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.',
  '', '## Running it', '',
  'The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.',
  '', 'Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.', '');
fs.writeFileSync(path.join(dest, 'README.md'), lines.join('\n'));
console.log(`exported ${copied.length} files to examples/${name} (${figures.length} figures, ${tables.length} tables); left out ${skipped.length} data or large files`);
