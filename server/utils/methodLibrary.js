/**
 * HydroClaw's own method scripts: one reviewed script per graph implementation, written
 * against the established package it names (HydroLang, the Python and R packages in the
 * graph). A plan step whose method has a library script runs that script; the agent does
 * not write or replace it. Agents write code only where the library has nothing yet
 * (figures, synthesis, a method not covered), and that code passes scriptGuard first.
 *
 * compute/methods/lib/index.json (and any index.<name>.json, merged):
 *   { "<method id>": { "file": "<runtime>/<name>.<ext>", "capability": "<id>",
 *                      "needs": ["<input key>", ...], "packages": [...], "tested": "<what it was run on>" } }
 * An entry may give `call` (a call spec) instead of `file`: the generic caller of its
 * runtime (compute/methods/lib/call/) then reads the inputs, calls the one named
 * package function and writes the result, so most methods need no script of their own.
 * A container method's entry gives `image` (the published image, pinned by digest) and `file`, a
 * Python adapter that writes the model's inputs and calls run_container(__IMAGE__, ...).
 * A method may list several such entries (variants); a step takes the first whose
 * `needs` it gives. A script reads inputs(): the step's data files by the keys in
 * `needs`, the capability's parameters by name (with the graph's defaults), and fails
 * when something is missing.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'compute', 'methods', 'lib');
let cache = null;

// index.json plus any index.<name>.json (one per contributor, so parallel work never edits one file).
async function index() {
  const files = (await fs.readdir(LIB).catch(() => [])).filter((f) => /^index(\.[\w-]+)?\.json$/.test(f)).sort();
  const stats = await Promise.all(files.map((f) => fs.stat(path.join(LIB, f))));
  const stamp = files.map((f, i) => f + ':' + stats[i].mtimeMs).join('|');
  if (cache && cache.stamp === stamp) return cache.entries;
  const entries = {};
  for (const f of files) {
    const part = JSON.parse(await fs.readFile(path.join(LIB, f), 'utf8'));
    delete part.$comment;
    for (const [k, v] of Object.entries(part)) entries[k] = entries[k] ? [].concat(entries[k], v) : v;
  }
  cache = { stamp, entries };
  return entries;
}

/**
 * The library script for a method, if there is one and the step gives it what it needs.
 * Returns { script, packages, file } | { missing: [...] } | null.
 */
export async function libraryScript(methodId, capability, stepInputs = {}) {
  if (!methodId) return null;
  const variants = [].concat((await index())[methodId] || [])
    .filter((e) => !(e.capability && capability && e.capability !== capability));
  if (!variants.length) return null;
  const have = stepInputs && typeof stepInputs === 'object' ? stepInputs : {};
  const lacks = (e) => (e.needs || []).filter((k) => have[k] == null);
  const entry = variants.find((e) => !lacks(e).length);
  if (!entry) return { missing: lacks(variants[0]), file: variants[0].file || CALLERS[runtimeOf(methodId, variants[0])] };
  if (entry.call) {
    // A call spec: the generic caller for the runtime, with the spec filled in.
    const runtime = runtimeOf(methodId, entry);
    const caller = CALLERS[runtime];
    if (!caller) return null;
    // The spec goes in as a JSON string literal, which Python, R and JavaScript all read the same way.
    const literal = JSON.stringify(JSON.stringify(entry.call));
    const script = lf(await fs.readFile(path.join(LIB, caller), 'utf8')).replace('__SPEC_STR__', () => literal);
    return { script, packages: entry.packages || null, file: `${caller} (${entry.call.function})` };
  }
  // A script shared by several methods reads which one it runs from __MODE__ (the entry's mode).
  const script = lf(await fs.readFile(path.join(LIB, entry.file), 'utf8')).replace('__MODE__', () => JSON.stringify(entry.mode || ''))
    .replace('__IMAGE__', () => JSON.stringify(entry.image || ''));
  return { script, packages: entry.packages || null, file: entry.file };
}

// Generic callers: one per runtime, driven by an entry's `call` spec (see compute/methods/lib/call/).
// R's parse(text=) rejects carriage returns, and a checkout may have CRLF line endings.
const lf = (s) => s.replace(/\r\n/g, '\n');
const CALLERS = { python: 'call/call.py', r: 'call/call.R', node: 'call/call.mjs' };
function runtimeOf(methodId, entry) {
  if (entry.runtime) return entry.runtime;
  const m = /@(\w+):/.exec(methodId || '');
  return m ? m[1].toLowerCase() : null;
}

/** Every library entry, as { method id, runtime, entry } (variants listed one by one). */
export async function libraryEntries() {
  return Object.entries(await index()).flatMap(([id, v]) => [].concat(v).map((e) => ({ id, runtime: runtimeOf(id, e), ...e })));
}

export async function libraryMethods() {
  return Object.keys(await index());
}

/**
 * How to call each library method, for agents choosing one: the inputs it needs and the
 * header comment of its script (inputs, columns read, parameters, outputs), or for a call
 * spec the package function and its arguments. So an agent never opens a script to learn
 * what a step takes. Returns { methodId: "…" } (at most ~1300 characters each).
 */
export async function libraryUsage() {
  const out = {};
  for (const [id, v] of Object.entries(await index())) {
    const e = [].concat(v)[0];
    let text = '';
    if (e.call) {
      // e.g. calls pymannkendall.original_test($values:file, alpha=$param:alpha): $param:<name> is a step parameter.
      const args = [...[].concat(e.call.args || []).map(String), ...Object.entries(e.call.kwargs || {}).map(([k, x]) => `${k}=${x}`)];
      text = `calls ${e.call.function}(${args.join(', ')})`;
    } else if (e.file) {
      const src = await fs.readFile(path.join(LIB, e.file), 'utf8').catch(() => '');
      const head = [];
      for (const line of src.split(/\r?\n/)) {
        const m = line.match(/^\s*(?:#'?|\/\/)\s?(.*)$/);
        if (!m) { if (head.length || line.trim()) break; continue; }
        if (/^!/.test(m[1])) continue; // shebang
        head.push(m[1].trim());
      }
      text = head.join(' ').replace(/\s+/g, ' ').trim();
    }
    const needs = (e.needs || []).length ? `inputs: ${e.needs.join(', ')}. ` : '';
    const s = `${needs}${text}`.trim();
    if (s) out[id] = s.length > 1300 ? `${s.slice(0, 1297)}…` : s;
  }
  return out;
}
