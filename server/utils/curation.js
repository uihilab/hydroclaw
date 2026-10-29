/**
 * server/utils/curation.js
 * ────────────────────────
 * Method curation: retrieval of candidate implementations for a node of the
 * method graph (a capability, or one method of it) from the code HydroClaw has
 * pinned, ranked by how well each candidate fits the node. This is the
 * retrieval step of skill induction (compute/graph/README.md §10): the agent
 * reviews a short ranked list with reasons instead of reading source code, and
 * every induced skill carries the record of why it was chosen.
 *
 * Corpus   method cards from compute/skills/_shared/index_source.py, one per
 *          public function of each source in ~/.hydroclaw/sources.
 * Query    built from the node, not typed by the agent: capability label,
 *          family and id, the labels and procedures of its methods, the
 *          variables (with aliases) and roles of its ports, plus any words
 *          the agent adds.
 * Score    s = 0.5·L + 0.3·T + 0.2·E
 *          L  relevance: BM25 of the card against the query, relative to the
 *             best card (or to a fixed share of a perfect match when every
 *             card matches weakly, so a weak corpus is not inflated).
 *          T  type fit: each required input port is matched to a distinct
 *             data parameter by kind (series, grid, table, geometry), by
 *             variable, and by role words in the names (obs, ref ↔ sim, pred);
 *             the return value is matched to the first output port by kind
 *             and role.
 *          E  evidence: the card cites a reference of the node's methods (DOI,
 *             or author and year), the source's tests call it, its parameters
 *             are documented, the source has a licence, the package is an
 *             implementation the graph already names.
 *          Cards whose parameters cannot carry a required port, or whose
 *          relevance is under 0.15 without strong evidence, are dropped.
 * Catalog  HydroApps listings for the same node (server/utils/hydroapps.js),
 *          reported separately: they are registered as sources before their
 *          functions can be ranked.
 */
import fs from 'fs/promises';
import path from 'path';
import { loadGraph, parseType } from './graph.js';
import { SOURCES_DIR, draftInputs } from './induction.js';
import { searchApps } from './hydroapps.js';

export const WEIGHTS = { text: 0.5, type: 0.3, evidence: 0.2 };
const MIN_RELEVANCE = 0.15;
const K1 = 1.2;
const B = 0.75;
const STOP = new Set('a an and are as at be by for from in into is it its of on or that the to with via per using use used than then this these those each one two all any not no its their which when where'.split(' '));

// ── Text ─────────────────────────────────────────────────────────────────────
export function tokens(text) {
  return String(text || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

const cardText = (mod, fn) => [
  fn.name, fn.name, mod.module.replace(/\.(py|ipynb|r|js|ts)$/i, ''),
  fn.doc, fn.summary, paramsOf(fn).map((p) => p.name).join(' '),
  Object.values(fn.params_doc || {}).join(' '), fn.returns_doc, mod.doc,
].filter(Boolean).join(' ');

function bm25(docs, query) {
  const N = docs.length || 1;
  const avg = docs.reduce((s, d) => s + d.length, 0) / N || 1;
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  const q = [...new Set(query)];
  const idf = (t) => Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
  // A card matching every query term once, at average length.
  const ideal = q.reduce((s, t) => s + idf(t), 0) || 1;
  return docs.map((d) => {
    const tf = new Map();
    for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    const hit = [];
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      hit.push(t);
      score += idf(t) * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.length / avg));
    }
    return { raw: score, terms: hit };
  }).map((r, _i, all) => {
    const top = Math.max(...all.map((x) => x.raw), 0.15 * ideal);
    return { L: r.raw / top, terms: r.terms };
  });
}

// ── The node ─────────────────────────────────────────────────────────────────
function variableLexicon(graph) {
  const lex = new Map();
  for (const [id, v] of Object.entries(graph.variables)) {
    for (const name of [id, ...(v.aliases || [])]) lex.set(String(name).toLowerCase(), id);
  }
  return lex;
}

/** The node to retrieve for: a capability, or a method (resolved to its capability). */
export function targetOf(graph, { capability, method }) {
  const m = method ? graph.methods[method] : null;
  if (method && !m) throw new Error(`Unknown method '${method}'`);
  const capId = capability || m?.capability;
  const cap = graph.capabilities[capId];
  if (!cap) throw new Error(`Unknown capability '${capId}'`);
  const methods = m ? [{ id: method, ...m }] : (graph.methodsByCapability[capId] || []).map((x) => ({ id: Object.keys(graph.methods).find((k) => graph.methods[k] === x), ...x }));
  const ports = (side) => Object.entries(cap[side] || {}).map(([name, spec]) => ({
    name, sig: typeof spec === 'object' ? spec.type : spec, optional: !!(spec && typeof spec === 'object' && spec.optional),
    type: parseType(spec, graph.aliases),
  }));
  const refKeys = [...new Set(methods.flatMap((x) => x.references || []))];
  const refs = refKeys.map((k) => ({ key: k, doi: String(graph.references[k]?.doi || '').toLowerCase() || null }));
  const packages = new Set(methods.flatMap((x) => (x.implementations || []).map((i) => String(i.package || '').toLowerCase())).filter(Boolean));
  return { id: capId, cap, methods, inPorts: ports('in'), outPorts: ports('out'), refs, packages };
}

function queryOf(graph, target, extra) {
  const { cap, methods, inPorts, outPorts } = target;
  const vars = [...inPorts, ...outPorts].flatMap((p) => (p.type?.vars || []).filter((v) => !v.startsWith('$')));
  const aliases = vars.flatMap((v) => [v, ...(graph.variables[v]?.aliases || [])]);
  const roles = outPorts.map((p) => p.type?.role).filter((r) => r && !r.startsWith('$'));
  return tokens([
    cap.label, cap.label, target.id.replace(/[._]/g, ' '), cap.family,
    methods.map((m) => `${m.label} ${m.label} ${m.procedure || ''}`).join(' '),
    aliases.join(' '), roles.join(' ').replace(/_/g, ' '), extra,
  ].join(' '));
}

// ── Type fit ─────────────────────────────────────────────────────────────────
const KIND_RULES = [
  [/geodataframe|geoseries|geometry|shapely|polygon|geojson|shapefile/, ['geometry']],
  [/xarray|xr\.|dataarray|dataset|netcdf|raster|grid|cube/, ['grid']],
  [/dataframe|pd\.df|table/, ['table', 'series']],
  [/series|ndarray|np\.|array|list\[float|sequence|iterable|timeseries|time series|vector/, ['series']],
  [/\b(float|int|bool|str|number|integer|string)\b/, ['scalar']],
];

function kindsOf(text) {
  const t = String(text || '').toLowerCase();
  for (const [re, kinds] of KIND_RULES) if (re.test(t)) return kinds;
  return null;
}

function hintParam(p, fn, lex) {
  const doc = fn.params_doc?.[p.name] || '';
  const kinds = kindsOf(`${p.ann || ''} ${doc}`) || (p.default !== undefined && /^-?[\d.]+$|^(True|False|None)$|^['"]/.test(p.default) ? ['scalar'] : null);
  const words = new Set([p.name.toLowerCase(), ...tokens(`${p.name} ${doc}`)]);
  const vars = [...words].map((w) => lex.get(w)).filter(Boolean);
  return { name: p.name, kinds, vars: [...new Set(vars)] };
}

// Role words in port and parameter names: an observation against a product.
const ROLE_GROUPS = [
  ['obs', 'observed', 'observation', 'observations', 'reference', 'ref', 'truth', 'measured', 'gauge', 'gage', 'station'],
  ['sim', 'simulated', 'simulation', 'pred', 'predicted', 'prediction', 'model', 'modelled', 'modeled', 'evaluated', 'est', 'estimate', 'estimated', 'forecast', 'product', 'satellite'],
];
const roleGroup = (name) => {
  const words = tokens(name);
  const i = ROLE_GROUPS.findIndex((g) => words.some((w) => g.includes(w)));
  return i < 0 ? null : i;
};

function portScore(port, hint) {
  const want = port.type;
  if (!want) return 0.5;
  let k;
  const open = /^[$*]/.test(want.kind);
  if (!hint.kinds) k = 0.5;
  else if (hint.kinds.includes('scalar') && hint.kinds.length === 1) return 0;
  else if (open || hint.kinds.includes(want.kind)) k = 1;
  else k = 0.15;
  const concrete = (want.vars || []).filter((v) => !v.startsWith('$'));
  const v = !concrete.length ? 1 : !hint.vars.length ? 0.75 : hint.vars.some((x) => concrete.includes(x)) ? 1 : 0.4;
  const pg = roleGroup(`${port.name} ${want.role || ''}`);
  const hg = roleGroup(hint.name);
  const r = pg === null || hg === null ? 1 : pg === hg ? 1.15 : 0.7;
  return Math.min(1, k * v * r);
}

// Cards indexed before parameters were recorded: read them from the signature.
function paramsOf(fn) {
  if (fn.params) return fn.params;
  return Object.entries(draftInputs(fn.sig)).map(([name, how]) => {
    const ann = String(fn.sig || '').match(new RegExp(`\\b${name}\\s*:\\s*([^=,)]+)`))?.[1]?.trim();
    return { name, ...(ann ? { ann } : {}), ...('default' in how || how.optional ? { default: String(how.default ?? 'None') } : {}) };
  });
}

function typeFit(target, fn, lex) {
  const hints = paramsOf(fn).map((p) => hintParam(p, fn, lex));
  const data = hints.filter((h) => !(h.kinds && h.kinds.length === 1 && h.kinds[0] === 'scalar'));
  // Ports that name a role (obs, sim…) choose first, so generic ports get the rest.
  const required = target.inPorts.filter((p) => !p.optional)
    .sort((a, b) => (roleGroup(`${b.name} ${b.type?.role || ''}`) !== null) - (roleGroup(`${a.name} ${a.type?.role || ''}`) !== null));
  const used = new Set();
  const bound = {};
  let sum = 0;
  for (const port of required) {
    let best = null;
    for (const h of data) {
      if (used.has(h.name)) continue;
      const s = portScore(port, h);
      if (!best || s > best.s) best = { h, s };
    }
    if (!best || best.s === 0) return { T: 0, bound, reason: `no parameter can carry port '${port.name}' (${port.sig})` };
    used.add(best.h.name);
    bound[port.name] = best.h.name;
    sum += best.s;
  }
  // A source node (no inputs) fits functions that take only settings.
  const Tin = required.length ? sum / required.length : (data.length ? 0.6 : 1);
  const out = target.outPorts[0]?.type;
  let Tout = 0.5;
  if (out) {
    const retText = `${(fn.sig || '').split('->')[1] || ''} ${fn.returns_doc || ''}`;
    const kinds = kindsOf(retText);
    const roleWords = tokens(String(out.role || '').replace(/_/g, ' '));
    const retWords = new Set(tokens(`${retText} ${fn.name} ${fn.doc || ''}`));
    const roleHit = roleWords.length && roleWords.every((w) => retWords.has(w));
    if (kinds && !kinds.includes(out.kind) && !(out.kind === 'table' && kinds.includes('series'))) Tout = 0.2;
    else if (kinds) Tout = roleHit || !roleWords.length ? 1 : 0.75;
    else if (roleHit) Tout = 0.75;
  }
  return { T: 0.7 * Tin + 0.3 * Tout, bound };
}

// ── Evidence ─────────────────────────────────────────────────────────────────
function evidenceOf(target, fn, mod, meta, index) {
  const items = [];
  let E = 0;
  const cited = [...(fn.refs || []), ...(mod.refs || []), ...(index.dois || []), ...(meta.doi ? [String(meta.doi).toLowerCase()] : [])].map((r) => String(r).toLowerCase());
  const doiHit = target.refs.find((r) => r.doi && cited.some((c) => c.includes(r.doi)));
  if (doiHit) { E += 0.5; items.push(`cites ${doiHit.key} (doi ${doiHit.doi})`); } else {
    const ay = target.refs.find((r) => cited.some((c) => {
      const m = c.match(/^([a-z'\-]+) ((?:19|20)\d{2})$/);
      return m && r.key.toLowerCase().startsWith(m[1]) && r.key.includes(m[2]);
    }));
    if (ay) { E += 0.3; items.push(`cites ${ay.key} by author and year`); }
  }
  if (meta.kind === 'package' && target.packages.has(String(meta.package || '').toLowerCase())) {
    E += 0.3; items.push(`package ${meta.package} is a named implementation of this node`);
  }
  if (fn.tested) { E += 0.15; items.push('called by the source\'s tests'); }
  if (fn.params_doc && Object.keys(fn.params_doc).length) { E += 0.1; items.push('parameters documented'); }
  if (meta.license && !/unknown|none/i.test(meta.license)) { E += 0.1; items.push(`licence ${meta.license}`); } else items.push('no licence found');
  return { E: Math.min(1, E), items };
}

// ── Corpus ───────────────────────────────────────────────────────────────────
async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

async function corpus(sourceIds) {
  const dirs = sourceIds?.length ? sourceIds : (await fs.readdir(SOURCES_DIR).catch(() => [])).filter((d) => !d.startsWith('.'));
  const cards = [];
  for (const id of dirs) {
    const root = path.join(SOURCES_DIR, id);
    const meta = await readJson(path.join(root, '.hydroclaw-source.json'));
    const index = await readJson(path.join(root, '.hydroclaw-index.json'));
    if (!meta || !index) continue;
    for (const mod of index.modules || []) {
      for (const fn of mod.functions || []) cards.push({ id, meta, index, mod, fn });
    }
  }
  return cards;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Adapter inputs drafted from the signature, with matched ports bound to their port names. */
function entryFor(target, c, bound) {
  const inputs = draftInputs(c.fn.sig);
  for (const [port, arg] of Object.entries(bound)) {
    if (!inputs[arg]) continue;
    if (inputs[arg].from === 'csv_column') inputs[arg] = { ...inputs[arg], param: port, column_param: `${port}_col` };
    else inputs[arg] = { ...inputs[arg], param: port };
  }
  const fnShort = c.fn.name.split('.').pop();
  return {
    id: slug(`${fnShort}-${c.id.split('@')[0]}`).slice(0, 60),
    capability: target.id,
    function: `${c.mod.module}:${c.fn.name}`,
    inputs,
  };
}

/**
 * Rank candidate implementations for a graph node.
 * @param {{projectPath?, capability?, method?, query?, sources?: string[], k?: number, catalog?: boolean}} opts
 */
export async function retrieveMethods({ projectPath, capability, method, query = '', sources, k = 5, catalog = true } = {}) {
  const graph = loadGraph({ projectPath });
  const target = targetOf(graph, { capability, method });
  const q = queryOf(graph, target, query);
  const lex = variableLexicon(graph);
  const cards = await corpus(sources);
  const rel = bm25(cards.map((c) => tokens(cardText(c.mod, c.fn))), q);

  const ranked = [];
  let dropped = 0;
  cards.forEach((c, i) => {
    const fit = typeFit(target, c.fn, lex);
    if (fit.T === 0) { dropped += 1; return; }
    const { E, items } = evidenceOf(target, c.fn, c.mod, c.meta, c.index);
    const L = rel[i].L;
    // Below this a card shares only incidental words with the node.
    if (L < MIN_RELEVANCE && E < 0.3) { dropped += 1; return; }
    const score = WEIGHTS.type * fit.T + WEIGHTS.text * L + WEIGHTS.evidence * E;
    ranked.push({ c, fit, L, terms: rel[i].terms, E, items, score });
  });
  ranked.sort((a, b) => b.score - a.score);

  const candidates = ranked.slice(0, k).map((r, n) => ({
    rank: n + 1,
    score: +r.score.toFixed(3),
    scores: { type: +r.fit.T.toFixed(2), text: +r.L.toFixed(2), evidence: +r.E.toFixed(2) },
    source: r.c.id,
    function: `${r.c.mod.module}:${r.c.fn.name}${r.c.fn.sig}`,
    doc: r.c.fn.doc || null,
    inducible: /\.(py|ipynb)$/i.test(r.c.mod.module),
    why: { ports: Object.fromEntries(Object.entries(r.fit.bound).map(([p, a]) => [p, a])), terms: r.terms.slice(0, 10), evidence: r.items },
    entry: entryFor(target, r.c, r.fit.bound),
  }));

  let listings;
  if (catalog) {
    // HydroApps matches every word, so back off from the label's first words
    // to each pair of adjacent words, then to its longest single words, until
    // a few listings come back (at most five calls).
    const words = String(query || target.cap.label).replace(/\([^)]*\)/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w.toLowerCase())).slice(0, 4);
    const pairs = words.slice(0, -1).map((w, i) => `${w} ${words[i + 1]}`);
    const singles = [...words].sort((a, b) => b.length - a.length).slice(0, 2);
    const tries = [...new Set([words.join(' '), ...pairs, ...singles].filter(Boolean))].slice(0, 5);
    const seen = new Map();
    let answered = false;
    for (const q of tries) {
      const found = await searchApps(q, { limit: 5 });
      if (!Array.isArray(found)) continue;
      answered = true;
      for (const a of found) if (!seen.has(a.slug)) seen.set(a.slug, a);
      if (seen.size >= 3) break;
    }
    // Keep listings that share at least two terms with the node's query.
    const qset = new Set(q);
    listings = answered ? [...seen.values()]
      .map((a) => ({ a, shared: [...new Set(tokens(`${a.title} ${a.summary || ''} ${(a.keywords || []).join(' ')}`))].filter((t) => qset.has(t)) }))
      .filter((x) => x.shared.length >= 2)
      .sort((x, y) => y.shared.length - x.shared.length)
      .slice(0, 5)
      .map(({ a, shared }) => ({
        slug: a.slug, title: a.title, type: a.type, version: a.latestVersion, tier: a.caseStudy || null, license: a.license || null, url: a.url, shared: shared.slice(0, 6),
      })) : null;
  }

  return {
    node: {
      capability: target.id, label: target.cap.label,
      in: target.inPorts.map((p) => `${p.name}: ${p.sig}${p.optional ? ' (optional)' : ''}`),
      out: target.outPorts.map((p) => `${p.name}: ${p.sig}`),
      methods: target.methods.map((m) => m.id), references: target.refs.map((r) => r.key),
    },
    weights: WEIGHTS,
    searched: { cards: cards.length, dropped, sources: [...new Set(cards.map((c) => c.id))].length },
    candidates,
    ...(listings !== undefined ? { catalog: listings, catalogNote: listings === null ? 'HydroApps did not answer' : 'Register a listing with register_source {hydroapp: slug} to rank its functions.' } : {}),
    next: candidates.length
      ? 'Review the top candidates; pass the chosen entry (edit inputs if needed) to register_skills, then set_references and validate_skill.'
      : 'No candidate in the registered sources. Register the code that implements this method (register_source), or a HydroApps listing, and retrieve again.',
  };
}

/** The curation record stored with an induced skill: how its function scored for its capability. */
export async function curationRecord({ projectPath, capability, sourceId, module, fnName }) {
  const graph = loadGraph({ projectPath });
  const target = targetOf(graph, { capability });
  const cards = await corpus([sourceId]);
  const i = cards.findIndex((c) => c.mod.module === module && c.fn.name === fnName);
  if (i < 0) return null;
  const c = cards[i];
  const rel = bm25(cards.map((x) => tokens(cardText(x.mod, x.fn))), queryOf(graph, target, ''))[i];
  const fit = typeFit(target, c.fn, variableLexicon(graph));
  const { E, items } = evidenceOf(target, c.fn, c.mod, c.meta, c.index);
  const score = WEIGHTS.type * fit.T + WEIGHTS.text * rel.L + WEIGHTS.evidence * E;
  return {
    capability, score: +score.toFixed(3),
    scores: { type: +fit.T.toFixed(2), text: +rel.L.toFixed(2), evidence: +E.toFixed(2) },
    ports: fit.bound, evidence: items, ...(fit.reason ? { warning: fit.reason } : {}),
    curatedAt: new Date().toISOString(),
  };
}
