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
  if (!entry) return { missing: lacks(variants[0]), file: variants[0].file };
  const script = await fs.readFile(path.join(LIB, entry.file), 'utf8');
  return { script, packages: entry.packages || null, file: entry.file };
}

export async function libraryMethods() {
  return Object.keys(await index());
}
