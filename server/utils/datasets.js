/**
 * server/utils/datasets.js
 * ────────────────────────
 * Registry of data the user already has: a folder or file of NetCDF, Zarr,
 * Parquet or CSV, described once (variables and units, grid, period) and
 * then used in place. Nothing is copied or refetched.
 *
 *   project scope: <project>/.hydroclaw/datasets.json
 *   user scope:    ~/.hydroclaw/datasets.json   (shared across projects)
 *
 * The manifest records the file list (count, total size) and checksums of a
 * small sample of files, so a run record can show which archive it read and
 * notice if the archive changed, without hashing hundreds of gigabytes.
 *
 * produces ({port: 'kind<time,space>[vars]'}) types the data for the method
 * graph; with it, the planner uses the dataset as a source (cost 0) before
 * any catalog dataset.
 */
import { promises as fs } from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import { loadGraph, parseType } from './graph.js';

const FORMATS = { netcdf: ['.nc', '.nc4', '.netcdf'], zarr: ['.zarr'], parquet: ['.parquet', '.pq'], csv: ['.csv'], geotiff: ['.tif', '.tiff'] };
const SAMPLE_FILES = 4;
const SAMPLE_BYTES = 1 << 20;
const MAX_LISTED = 200000;

const projectFile = (projectPath) => path.join(projectPath, '.hydroclaw', 'datasets.json');
const userFile = () => path.join(os.homedir(), '.hydroclaw', 'datasets.json');

async function readList(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')).datasets || []; } catch { return []; }
}

async function writeList(file, datasets) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ datasets }, null, 2));
}

function detectFormat(p, files) {
  const lower = p.toLowerCase();
  for (const [fmt, exts] of Object.entries(FORMATS)) if (exts.some((e) => lower.endsWith(e))) return fmt;
  const counts = {};
  for (const f of files.slice(0, 500)) {
    const ext = path.extname(f).toLowerCase();
    const fmt = Object.entries(FORMATS).find(([, exts]) => exts.includes(ext))?.[0];
    if (fmt) counts[fmt] = (counts[fmt] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

async function listFiles(root, pattern) {
  const st = await fs.stat(root);
  if (st.isFile()) return [{ rel: path.basename(root), size: st.size, mtime: st.mtimeMs }];
  // A .zarr store is one dataset even though it's a directory.
  if (root.toLowerCase().endsWith('.zarr')) return [{ rel: '.', size: 0, mtime: st.mtimeMs }];
  const re = pattern ? new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
  const out = [];
  const walk = async (dir, depth) => {
    if (depth > 6 || out.length >= MAX_LISTED) return;
    for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name.toLowerCase().endsWith('.zarr')) out.push({ rel: path.relative(root, p), size: 0, mtime: 0 });
        else await walk(p, depth + 1);
      } else if (!re || re.test(e.name)) {
        const s = await fs.stat(p).catch(() => null);
        if (s) out.push({ rel: path.relative(root, p), size: s.size, mtime: s.mtimeMs });
      }
    }
  };
  await walk(root, 0);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

async function sampleHash(root, files) {
  const picks = files.length <= SAMPLE_FILES ? files
    : [0, Math.floor(files.length / 3), Math.floor((2 * files.length) / 3), files.length - 1].map((i) => files[i]);
  const out = [];
  for (const f of picks) {
    const p = f.rel === '.' || f.rel === path.basename(root) ? root : path.join(root, f.rel);
    try {
      const st = await fs.stat(p);
      if (!st.isFile()) continue;
      const fh = await fs.open(p, 'r');
      const buf = Buffer.alloc(Math.min(SAMPLE_BYTES, st.size));
      await fh.read(buf, 0, buf.length, 0);
      await fh.close();
      out.push({ file: f.rel, size: st.size, headSha256: crypto.createHash('sha256').update(buf).digest('hex') });
    } catch {}
  }
  return out;
}

/**
 * Register (or update) a dataset.
 * @param {object} d { id, path, scope: 'project'|'user', format?, pattern? (e.g. '*.nc'),
 *   variables: { <canonical name>: { var: <name in files>, units: <as stored>, toUnits?, scale?, offset? } },
 *   grid?: { resolution, crs }, period?: { start, end }, description?, source? (provenance/URL) }
 */
export async function registerDataset(projectPath, d) {
  if (!d?.id || !/^[A-Za-z0-9_.-]{1,64}$/.test(d.id)) throw new Error('id is required (letters, digits, _ . -)');
  if (!d.path || !path.isAbsolute(d.path)) throw new Error('path must be an absolute path to a file or folder');
  const st = await fs.stat(d.path).catch(() => null);
  if (!st) throw new Error(`Path not found: ${d.path}`);
  const files = await listFiles(d.path, d.pattern);
  if (!files.length) throw new Error(`No files${d.pattern ? ` matching ${d.pattern}` : ''} under ${d.path}`);
  const format = d.format || detectFormat(d.path, files.map((f) => f.rel));
  if (!format) throw new Error('Could not detect the format; pass format (netcdf, zarr, parquet, csv, geotiff)');
  const produces = checkProduces(d.produces, projectPath);

  const entry = {
    id: d.id,
    path: path.resolve(d.path),
    format,
    pattern: d.pattern || null,
    variables: d.variables || {},
    produces,
    grid: d.grid || null,
    period: d.period || null,
    description: d.description || null,
    source: d.source || null,
    manifest: {
      files: files.length,
      totalBytes: files.reduce((t, f) => t + f.size, 0),
      first: files[0].rel,
      last: files[files.length - 1].rel,
      sample: await sampleHash(d.path, files),
      truncated: files.length >= MAX_LISTED,
    },
    registeredAt: new Date().toISOString(),
    scope: d.scope === 'user' ? 'user' : 'project',
  };
  const file = entry.scope === 'user' ? userFile() : projectFile(projectPath);
  const list = (await readList(file)).filter((x) => x.id !== entry.id);
  list.push(entry);
  await writeList(file, list);
  return entry;
}

/** Type signatures must parse and name variables the graph knows (canonical ids). */
function checkProduces(produces, projectPath) {
  if (produces == null) return null;
  if (typeof produces !== 'object' || Array.isArray(produces) || !Object.keys(produces).length) {
    throw new Error("produces must be {port: 'kind<time,space>[variables]'}, e.g. {flow: 'series<daily,point>[discharge]'}");
  }
  const graph = loadGraph({ projectPath });
  for (const [port, sig] of Object.entries(produces)) {
    const t = parseType(sig, graph.aliases);
    if (!t) throw new Error(`produces.${port}: cannot parse '${sig}' (kind<time,space>[variables])`);
    const unknown = t.vars.filter((v) => !v.startsWith('$') && v !== '*' && !graph.variables[v]);
    if (unknown.length) throw new Error(`produces.${port}: unknown variable(s) ${unknown.join(', ')}; use the graph's canonical ids (describe_capability lists them)`);
  }
  return produces;
}

/** Datasets visible to a project: its own, then the user's (project wins on id clashes). */
export async function listDatasets(projectPath) {
  const project = projectPath ? await readList(projectFile(projectPath)) : [];
  const ids = new Set(project.map((d) => d.id));
  return [...project, ...(await readList(userFile())).filter((d) => !ids.has(d.id))];
}

export async function getDataset(projectPath, id) {
  return (await listDatasets(projectPath)).find((d) => d.id === id) || null;
}

/** Paths of registered datasets: the only locations outside the project a skill may read. */
export async function registeredPaths(projectPath) {
  return (await listDatasets(projectPath)).map((d) => d.path);
}

/** Compact one-line-per-dataset view for agents. */
export function describeDatasets(list) {
  return list.map((d) => ({
    id: d.id, scope: d.scope, format: d.format, files: d.manifest?.files,
    sizeGB: d.manifest ? Math.round((d.manifest.totalBytes / 1e9) * 100) / 100 : null,
    variables: Object.keys(d.variables || {}), period: d.period, grid: d.grid,
    produces: d.produces || null,
    ...(d.produces ? {} : { note: 'Not a plan source until produces is set' }),
  }));
}
