#!/usr/bin/env node
/**
 * Checks the method graph (compute/graph): referential errors, warnings,
 * counts per domain and connectivity from open datasets.
 *
 *   node scripts/check-graph.mjs                 errors, warnings summary, stats, connectivity
 *   node scripts/check-graph.mjs --domain ocean_coastal   only that domain's errors
 *   node scripts/check-graph.mjs --verify-refs   resolve DOIs via Crossref, flag title mismatches
 *   node scripts/check-graph.mjs --write-bib     append verified references to compute/references.bib
 *   node scripts/check-graph.mjs --json          machine-readable output
 *   node scripts/check-graph.mjs --since origin/main   also apply the contribution rules
 *                                                to capabilities, methods and variables added since that git ref
 *   node scripts/check-graph.mjs --project <path>      load that project's layer and apply the rules to its proposals
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadGraph, lintGraph, graphStats, connectivity, checkContribution, CORE_GRAPH_DIR } from '../server/utils/graph.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIB = path.join(__dirname, '..', 'compute', 'references.bib');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);

const since = opt('--since');
const projectPath = opt('--project') && path.resolve(opt('--project'));
const graph = loadGraph({ projectPath, refresh: true });
const domain = opt('--domain');
const { errors, warnings } = lintGraph(graph, { domain });
const added = since ? addedSince(since) : projectPath ? layerIds('project') : null;
const contrib = added ? checkContribution(graph, added) : null;
const failed = errors.length + (contrib?.errors.length || 0);

if (flag('--verify-refs') || flag('--write-bib')) {
  await verifyRefs(flag('--write-bib'));
  process.exit(0);
}

const stats = graphStats(graph);
const conn = connectivity(graph, { auth: 'none' });
const connAll = connectivity(graph);
if (flag('--json')) {
  console.log(JSON.stringify({ errors, warnings, contribution: contrib && { added, warnings: contrib.warnings }, stats, connectivity: { open: conn, any: { reachable: connAll.reachable.length, unreachable: connAll.unreachable } } }, null, 1));
  process.exit(failed ? 1 : 0);
}

console.log(`Errors: ${errors.length}`);
for (const e of errors.slice(0, 80)) console.log(`  ✗ ${e.where || e.file}: ${e.error}`);
const byKind = {};
for (const w of warnings) byKind[w.warning.replace(/'.*'/, '').split(':')[0]] = (byKind[w.warning.replace(/'.*'/, '').split(':')[0]] || 0) + 1;
console.log(`Warnings: ${warnings.length} ${JSON.stringify(byKind)}`);
if (flag('--warnings')) for (const w of warnings) console.log(`  ! ${w.where}: ${w.warning}`);
if (contrib) {
  const n = (k) => `${added[k].length} ${k}`;
  console.log(`\nContribution rules (${since ? `added since ${since}` : 'project proposals'}): ${n('capabilities')}, ${n('methods')}, ${n('variables')}; ${contrib.errors.length} errors`);
  for (const e of contrib.errors) console.log(`  ✗ ${e.where}: ${e.error}`);
  for (const w of contrib.warnings) console.log(`  ! ${w.where}: ${w.warning}`);
}
if (!domain) {
  console.log('\nPer domain (capabilities / methods / implementations / holes / datasets / packages):');
  for (const [d, r] of Object.entries(stats.domains)) console.log(`  ${d.padEnd(16)} ${r.capabilities} / ${r.methods} / ${r.implementations} / ${r.holes} / ${r.datasets} / ${r.packages}  [${r.runtimes.join(', ')}]`);
  console.log(`Totals: ${JSON.stringify(stats.totals)}`);
  console.log(`\nConnectivity: ${conn.reachable.length}/${conn.reachable.length + conn.unreachable.length} capabilities reachable from open datasets (${connAll.reachable.length} with credentialed datasets); ${conn.types} data types reachable.`);
  if (connAll.unreachable.length) console.log(`  Unreachable: ${connAll.unreachable.join(', ')}`);
}
process.exit(failed ? 1 : 0);

// ── Contributions ───────────────────────────────────────────────────────────

/** Ids in the core graph files now that are not in them at a git ref (a pull request's base). */
function addedSince(ref) {
  const repo = path.join(__dirname, '..');
  const files = ['variables.json', 'glue.json', ...fs.readdirSync(path.join(CORE_GRAPH_DIR, 'domains')).map((f) => `domains/${f}`)]
    .filter((f) => f.endsWith('.json'));
  const out = { capabilities: [], methods: [], variables: [] };
  for (const f of files) {
    const now = JSON.parse(fs.readFileSync(path.join(CORE_GRAPH_DIR, f), 'utf8'));
    let then = {};
    try {
      then = JSON.parse(execFileSync('git', ['show', `${ref}:compute/graph/${f}`], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch { /* a new file: everything in it is added */ }
    for (const k of Object.keys(out)) out[k].push(...Object.keys(now[k] || {}).filter((id) => !(then[k] || {})[id]));
  }
  return out;
}

/** Ids defined in one layer of the loaded graph. */
function layerIds(layer) {
  const ids = (bag) => Object.values(bag).filter((x) => x.layer === layer).map((x) => x.id);
  return { capabilities: ids(graph.capabilities), methods: ids(graph.methods), variables: ids(graph.variables) };
}

// ── References ──────────────────────────────────────────────────────────────

function words(s) {
  return new Set(String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 3));
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Crossref's public pool rate-limits bursts: one request at a time, backing off on 429.
async function crossref(doi) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { headers: { 'User-Agent': 'HydroClaw-graph-check/1.0' } });
    if (r.status === 429 || r.status >= 500) { await sleep(2000 * 2 ** attempt); continue; }
    if (!r.ok) return null;
    await sleep(300);
    return (await r.json()).message;
  }
  throw new Error('Crossref rate limit');
}

function bibtex(key, m) {
  const authors = (m.author || []).map((a) => (a.family ? `${a.family}, ${a.given || ''}`.trim() : a.name)).join(' and ');
  const year = m.issued?.['date-parts']?.[0]?.[0] || '';
  const type = m.type === 'journal-article' ? 'article' : m.type === 'book' ? 'book' : m.type?.includes('proceedings') ? 'inproceedings' : 'misc';
  const f = { author: authors, title: `{${(m.title || [''])[0]}}`, year, journal: (m['container-title'] || [])[0], volume: m.volume, number: m.issue, pages: m.page, publisher: type === 'book' ? m.publisher : undefined, doi: m.DOI };
  const body = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `  ${k} = {${String(v).replace(/^\{|\}$/g, '')}}`).join(',\n');
  return `@${type}{${key},\n${body}\n}\n`;
}

async function verifyRefs(write) {
  const refs = Object.values(graph.references).filter((r) => !graph.bib.has(r.id));
  const out = { verified: [], mismatch: [], unresolved: [], urlOnly: [] };
  const queue = [...refs];
  const work = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      if (!r.doi) { out.urlOnly.push(r.id); continue; }
      try {
        const m = await crossref(r.doi);
        if (!m) { out.unresolved.push(`${r.id} (${r.doi})`); continue; }
        const title = (m.title || [''])[0].split(' / ')[0];
        const tw = words(title);
        const cw = words(r.cite);
        const overlap = [...tw].filter((w) => cw.has(w)).length / Math.max(1, tw.size);
        if (overlap >= 0.6) out.verified.push({ r, m });
        else out.mismatch.push(`${r.id}: DOI ${r.doi} is "${title}" — cite says "${r.cite}"`);
      } catch (e) {
        out.unresolved.push(`${r.id} (${e.message})`);
      }
    }
  };
  await work();
  console.log(`Verified by DOI: ${out.verified.length}`);
  console.log(`Title mismatch: ${out.mismatch.length}`);
  for (const x of out.mismatch) console.log(`  ✗ ${x}`);
  console.log(`DOI not found: ${out.unresolved.length}`);
  for (const x of out.unresolved) console.log(`  ? ${x}`);
  console.log(`URL only (check by hand before citing): ${out.urlOnly.length}${out.urlOnly.length ? `\n  ${out.urlOnly.join(', ')}` : ''}`);
  if (write && out.verified.length) {
    const entries = out.verified.map(({ r, m }) => bibtex(r.id, m)).join('\n');
    fs.appendFileSync(BIB, `\n% ── Added from the method graph after Crossref verification ──\n${entries}`);
    console.log(`Appended ${out.verified.length} entries to compute/references.bib`);
  }
}
