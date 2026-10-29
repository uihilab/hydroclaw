/**
 * server/utils/induction.js
 * ─────────────────────────
 * Growing the capability graph on demand: when a request needs a method
 * HydroClaw doesn't have, the agent points at the code that implements it
 * (a git repository or a local folder, typically the one linked to a paper),
 * and HydroClaw turns functions in that code into registered skills.
 *
 * Division of labour, chosen to keep token cost low:
 *   - the scaffold pins the source, indexes it statically, generates adapters
 *     and manifests, runs validation, and records provenance;
 *   - the agent only reads the compact index and returns a small mapping
 *     (function → capability, inputs, output).
 *
 * Sources live in ~/.hydroclaw/sources/<id>/ as a pinned snapshot (git commit,
 * or a content-hashed copy of a local folder's code). Induced skills land in
 * <project>/.hydroclaw/skills/ with status "induced"; validation against
 * published values promotes them to "validated"; promote copies a validated
 * skill to the user library (~/.hydroclaw/skills/).
 */
import { promises as fs } from 'fs';
import { execFile } from 'child_process';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPythonBin } from './pythonEnv.js';
import { projectSkillsDir, USER_SKILLS_DIR, loadSkillManifest, runSkillOnce } from './skillRunner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_DIR = path.join(__dirname, '..', '..', 'compute', 'skills', '_shared');
export const SOURCES_DIR = path.join(os.homedir(), '.hydroclaw', 'sources');
const CODE_EXT = new Set(['.py', '.r', '.js', '.mjs', '.ts', '.txt', '.toml', '.yml', '.yaml', '.cfg', '.md', '.json']);
const MAX_SNAPSHOT_FILE = 1_500_000;
const INDEX_CHARS = 3500;

// Common import-name → pip-name differences.
const PIP_NAME = { sklearn: 'scikit-learn', yaml: 'pyyaml', cv2: 'opencv-python', PIL: 'pillow', skimage: 'scikit-image', dateutil: 'python-dateutil', bs4: 'beautifulsoup4' };

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 20 * 1024 * 1024, ...opts }, (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || err?.message || '') }));
  });
}

const slug = (s) => s.replace(/^https?:\/\//, '').replace(/\.git$/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase();

async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

async function licenseOf(root) {
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
    const text = await fs.readFile(path.join(root, name), 'utf8').catch(() => null);
    if (text) return text.split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 80) || 'present';
  }
  // Packages: License or License-Expression field, else the license classifier, of the wheel/sdist metadata.
  const entries = await fs.readdir(root).catch(() => []);
  const metaDir = entries.find((n) => n.endsWith('.dist-info'));
  const meta = await fs.readFile(metaDir ? path.join(root, metaDir, 'METADATA') : path.join(root, 'PKG-INFO'), 'utf8').catch(() => null);
  if (meta) {
    const field = meta.match(/^License(?:-Expression)?: *(.+)$/m)?.[1]?.trim();
    if (field && field !== 'UNKNOWN') return field.slice(0, 80);
    const cls = meta.match(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/m)?.[1]?.trim();
    if (cls) return cls.slice(0, 80);
  }
  return null;
}

async function copyCode(from, to) {
  const hash = crypto.createHash('sha256');
  const walk = async (dir) => {
    for (const e of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'data', 'outputs', 'figures'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { await walk(p); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (!CODE_EXT.has(ext) && !/^(LICENSE|COPYING|README)/i.test(e.name)) continue;
      const st = await fs.stat(p);
      if (st.size > MAX_SNAPSHOT_FILE) continue;
      const buf = await fs.readFile(p);
      hash.update(path.relative(from, p)).update(buf);
      const dest = path.join(to, path.relative(from, p));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, buf);
    }
  };
  await walk(from);
  return hash.digest('hex');
}

/**
 * Register and pin a source, then index it.
 * @param {{url?: string, path?: string, ref?: string, doi?: string, id?: string}} src
 *   url: git repository (cloned with the user's own git credentials);
 *   path: local folder (its code is snapshotted so later edits can't change results).
 */
/**
 * An established package as a source: a PyPI release (wheel, or sdist when no
 * wheel exists) unpacked and pinned to its exact version, so its functions can
 * be induced like those of a paper repository. id: <name>@<version>.
 */
async function registerPackage(spec) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(==[A-Za-z0-9._+!-]+)?$/.test(spec)) throw new Error('package must look like name or name==version');
  const py = await getPythonBin();
  const tmp = path.join(SOURCES_DIR, `.pkg-${Date.now()}`);
  await fs.mkdir(tmp, { recursive: true });
  let dl = await run(py, ['-m', 'pip', 'download', spec, '--no-deps', '--only-binary', ':all:', '-d', tmp, '--quiet']);
  if (!dl.ok) dl = await run(py, ['-m', 'pip', 'download', spec, '--no-deps', '--no-binary', ':all:', '-d', tmp, '--quiet']);
  if (!dl.ok) { await fs.rm(tmp, { recursive: true, force: true }); throw new Error(`pip download ${spec} failed: ${dl.stderr.slice(-300)}`); }
  const [file] = await fs.readdir(tmp);
  const unpack = await run(py, ['-c', [
    'import sys, zipfile, tarfile, pathlib',
    'f, d = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])',
    'zipfile.ZipFile(f).extractall(d) if f.suffix in (".whl", ".zip") else tarfile.open(f).extractall(d)',
  ].join('\n'), path.join(tmp, file), path.join(tmp, 'src')]);
  if (!unpack.ok) throw new Error(`Could not unpack ${file}: ${unpack.stderr.slice(-200)}`);
  // sdists unpack into <name>-<version>/; wheels unpack at the root.
  let srcRoot = path.join(tmp, 'src');
  const inner = await fs.readdir(srcRoot);
  if (inner.length === 1 && (await fs.stat(path.join(srcRoot, inner[0]))).isDirectory() && /-\d/.test(inner[0])) srcRoot = path.join(srcRoot, inner[0]);
  const m = file.match(/^([A-Za-z0-9_.]+?)-(\d[^-]*?)(?:-|\.tar\.gz$|\.zip$)/);
  const name = (m?.[1] || spec.split('==')[0]).toLowerCase().replace(/_/g, '-');
  const version = m?.[2] || 'unknown';
  const id = `${slug(name)}@${version}`;
  const root = path.join(SOURCES_DIR, id);
  if (await fs.stat(root).catch(() => null)) await fs.rm(tmp, { recursive: true, force: true });
  else { await fs.rename(srcRoot, root); await fs.rm(tmp, { recursive: true, force: true }); }
  return indexSource({ id, root, kind: 'package', origin: `pypi:${name}==${version}`, commit: version, package: name, version, doi: null });
}

/**
 * A HydroApps listing as a source: its public download (notebook, workflow,
 * container or project bundle), unpacked and pinned to the listing version.
 * id: <slug>@<version>. Licence and DOI come from the listing.
 */
async function registerHydroApp(slugArg) {
  const { getApp } = await import('./hydroapps.js');
  const app = await getApp(String(slugArg));
  if (!app || typeof app !== 'object' || !app.slug) throw new Error(`HydroApps has no listing '${slugArg}'`);
  const latest = app.latest || {};
  const url = latest.download || latest.externalUrl;
  if (!latest.download) {
    throw new Error(`HydroApps listing '${app.slug}' has no public download${latest.externalUrl ? ` (it links to ${latest.externalUrl}; register that repository with url)` : ''}. Register its code with url or path instead.`);
  }
  const id = `${slug(app.slug)}@${latest.version || 'latest'}`;
  const root = path.join(SOURCES_DIR, id);
  const meta = { id, root, kind: 'hydroapp', origin: app.url, commit: latest.version || null, doi: app.doi || null, listing: { slug: app.slug, type: latest.type, title: app.title, license: app.license, caseStudy: app.caseStudy || null } };
  if (await fs.stat(root).catch(() => null)) return indexSource(meta);
  const tmp = path.join(SOURCES_DIR, `.app-${Date.now()}`);
  await fs.mkdir(tmp, { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download of ${app.slug} failed: HTTP ${res.status}`);
  const name = (new URL(res.url || url).pathname.split('/').pop() || 'download').replace(/[^\w.-]/g, '_');
  await fs.writeFile(path.join(tmp, name), Buffer.from(await res.arrayBuffer()));
  const py = await getPythonBin();
  const unpack = await run(py, ['-c', [
    'import sys, zipfile, tarfile, pathlib, shutil',
    'f, d = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])',
    'd.mkdir(parents=True, exist_ok=True)',
    'if zipfile.is_zipfile(f): zipfile.ZipFile(f).extractall(d)',
    'elif tarfile.is_tarfile(f): tarfile.open(f).extractall(d)',
    'else: shutil.copy(f, d / f.name)',
  ].join('\n'), path.join(tmp, name), path.join(tmp, 'src')]);
  if (!unpack.ok) throw new Error(`Could not unpack ${name}: ${unpack.stderr.slice(-200)}`);
  let srcRoot = path.join(tmp, 'src');
  const inner = await fs.readdir(srcRoot);
  if (inner.length === 1 && (await fs.stat(path.join(srcRoot, inner[0]))).isDirectory()) srcRoot = path.join(srcRoot, inner[0]);
  await fs.rename(srcRoot, root);
  await fs.rm(tmp, { recursive: true, force: true });
  return indexSource(meta);
}

export async function registerSource(src) {
  if (src?.package) { await fs.mkdir(SOURCES_DIR, { recursive: true }); return registerPackage(String(src.package)); }
  if (src?.hydroapp) { await fs.mkdir(SOURCES_DIR, { recursive: true }); return registerHydroApp(src.hydroapp); }
  if (!src?.url && !src?.path) throw new Error('Give url (git repository), path (local folder), package (PyPI name or name==version) or hydroapp (HydroApps listing slug)');
  await fs.mkdir(SOURCES_DIR, { recursive: true });
  let root, commit, kind, origin;
  if (src.url) {
    if (!/^(https:\/\/|git@)[\w.@:/~-]+$/.test(src.url)) throw new Error('url must be an https or ssh git URL');
    kind = 'repo';
    origin = src.url;
    const tmp = path.join(SOURCES_DIR, `.clone-${Date.now()}`);
    const clone = await run('git', ['clone', '--quiet', '--depth', '50', src.url, tmp]);
    if (!clone.ok) throw new Error(`git clone failed (is the repository public, or are your git credentials set up?): ${clone.stderr.slice(-300)}`);
    if (src.ref) {
      const co = await run('git', ['checkout', '--quiet', src.ref], { cwd: tmp });
      if (!co.ok) throw new Error(`git checkout ${src.ref} failed: ${co.stderr.slice(-200)}`);
    }
    commit = (await run('git', ['rev-parse', 'HEAD'], { cwd: tmp })).stdout.trim();
    const id = `${src.id ? slug(src.id) : slug(src.url)}@${commit.slice(0, 12)}`;
    root = path.join(SOURCES_DIR, id);
    if (await fs.stat(root).catch(() => null)) await fs.rm(tmp, { recursive: true, force: true });
    else await fs.rename(tmp, root);
    return indexSource({ id, root, kind, origin, commit, doi: src.doi || null });
  }
  if (!path.isAbsolute(src.path)) throw new Error('path must be absolute');
  const st = await fs.stat(src.path).catch(() => null);
  if (!st?.isDirectory()) throw new Error(`Folder not found: ${src.path}`);
  kind = 'local';
  origin = path.resolve(src.path);
  const git = await run('git', ['rev-parse', 'HEAD'], { cwd: src.path });
  const dirty = git.ok ? (await run('git', ['status', '--porcelain', '--', '.'], { cwd: src.path })).stdout.trim().length > 0 : null;
  const tmp = path.join(SOURCES_DIR, `.snap-${Date.now()}`);
  const contentHash = await copyCode(src.path, tmp);
  commit = git.ok && !dirty ? git.stdout.trim() : `content-${contentHash.slice(0, 16)}`;
  const id = `${src.id ? slug(src.id) : slug(path.basename(src.path))}@${commit.replace('content-', 'c').slice(0, 12)}`;
  root = path.join(SOURCES_DIR, id);
  if (await fs.stat(root).catch(() => null)) await fs.rm(tmp, { recursive: true, force: true });
  else await fs.rename(tmp, root);
  return indexSource({ id, root, kind, origin, commit, gitCommit: git.ok ? git.stdout.trim() : null, dirty, doi: src.doi || null });
}

async function indexSource(meta) {
  const py = await getPythonBin();
  const idx = await run(py, [path.join(SHARED_DIR, 'index_source.py'), meta.root, path.join(meta.root, '.hydroclaw-index.json')]);
  if (!idx.ok) throw new Error(`Indexing failed: ${idx.stderr.slice(-400)}`);
  const index = await readJson(path.join(meta.root, '.hydroclaw-index.json'));
  const { listing, ...rest } = meta;
  const full = { ...rest, ...(listing ? { listing } : {}), license: listing?.license || await licenseOf(meta.root), indexedAt: new Date().toISOString(), counts: index.counts };
  await fs.writeFile(path.join(meta.root, '.hydroclaw-source.json'), JSON.stringify(full, null, 2));
  return full;
}

export async function listSources() {
  const dirs = await fs.readdir(SOURCES_DIR, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const d of dirs.filter((x) => x.isDirectory() && !x.name.startsWith('.'))) {
    const meta = await readJson(path.join(SOURCES_DIR, d.name, '.hydroclaw-source.json'));
    if (meta) out.push(meta);
  }
  return out;
}

async function loadSource(id) {
  const root = path.join(SOURCES_DIR, id);
  const meta = await readJson(path.join(root, '.hydroclaw-source.json'));
  const index = await readJson(path.join(root, '.hydroclaw-index.json'));
  if (!meta || !index) throw new Error(`Unknown source '${id}'. Register it first (register_source).`);
  return { meta, index, root };
}

/**
 * Compact view of a source's index, capped to a few thousand characters.
 * No arguments: README excerpt + module list. module: that module's functions.
 * query: functions whose name/docstring match all terms, across modules.
 */
export async function inspectSource(id, { module, query, page = 0 } = {}) {
  const { meta, index } = await loadSource(id);
  const head = { source: id, origin: meta.origin, commit: meta.commit, license: meta.license, counts: index.counts };
  let body;
  if (module) {
    const m = index.modules.find((x) => x.module === module || x.module.endsWith(`/${module}`));
    if (!m) throw new Error(`No module '${module}' in ${id}`);
    body = { module: m.module, doc: m.doc, third_party: m.third_party, functions: m.functions.map((f) => `${f.name}${f.sig}${f.doc ? ` — ${f.doc}` : ''}`) };
  } else if (query) {
    const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    const hits = index.modules.flatMap((m) => (m.functions || []).filter((f) => {
      const hay = `${m.module} ${f.name} ${f.doc || ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    }).map((f) => `${m.module}:${f.name}${f.sig}${f.doc ? ` — ${f.doc}` : ''}`));
    body = { query, matches: hits };
  } else {
    body = {
      readme: index.readme ? index.readme.slice(0, 900) : null,
      requirements: Object.keys(index.requirements || {}),
      modules: index.modules.map((m) => `${m.module} (${(m.functions || []).length} fn)${m.doc ? ` — ${m.doc}` : ''}`),
    };
  }
  // Page long lists (60 items or ~3.5K characters per page) instead of returning everything.
  const listKey = ['functions', 'matches', 'modules'].find((k) => Array.isArray(body[k]));
  if (listKey) {
    const all = body[listKey];
    const items = [];
    let size = 0;
    for (const item of all.slice(page * 60, page * 60 + 60)) {
      if (size + item.length > INDEX_CHARS) break;
      items.push(item);
      size += item.length;
    }
    const end = page * 60 + items.length;
    body[listKey] = items;
    if (end < all.length) body.more = `${all.length - end} more; call again with page=${page + 1}`;
  }
  return { ...head, ...body };
}

// ── Adapter generation ───────────────────────────────────────────────────────
const ADAPTER = (spec) => `#!/usr/bin/env python3
# Generated by HydroClaw skill induction. Calls ${spec.module}:${spec.function}
# from the pinned source ${spec.sourceId} (${spec.origin} @ ${spec.commit}).
# Regenerate with register_skills rather than editing by hand.
import importlib.util
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.environ.get('HYDROCLAW_SHARED', ''))
from hydroclaw import emit, fail, complete, out, _Done  # noqa: E402

SOURCE_ROOT = Path(${JSON.stringify(spec.sourceRoot)})
MODULE = ${JSON.stringify(spec.module)}
FUNCTION = ${JSON.stringify(spec.function)}
INPUTS = json.loads(${JSON.stringify(JSON.stringify(spec.inputs))})
OUTPUT = json.loads(${JSON.stringify(JSON.stringify(spec.output))})
GLUE_PRE = ${JSON.stringify(spec.glue?.pre || '')}
GLUE_POST = ${JSON.stringify(spec.glue?.post || '')}


def param(key):
    return os.environ.get('SKILL_PARAM_' + key.upper(), '')


def coerce(raw, kind):
    if raw == '':
        return None
    if kind == 'number':
        return float(raw)
    if kind == 'int':
        return int(float(raw))
    if kind == 'bool':
        return raw.lower() in ('1', 'true', 'yes')
    if kind == 'json':
        return json.loads(raw)
    return raw


def build_inputs():
    import pandas as pd
    args = {}
    for name, how in INPUTS.items():
        src = how.get('from', 'param')
        key = how.get('param', name)
        if src == 'constant':
            args[name] = how.get('value')
            continue
        raw = param(key)
        if raw == '' and 'default' in how:
            args[name] = how['default']
            continue
        if raw == '':
            if how.get('optional'):
                continue
            fail(f"Parameter '{key}' is required (input '{name}' of {FUNCTION})")
        if src == 'param':
            args[name] = coerce(raw, how.get('type', 'string'))
        elif src in ('csv', 'csv_column'):
            df = pd.read_parquet(raw) if raw.lower().endswith('.parquet') else pd.read_csv(raw)
            date_col = how.get('date_col', 'date')
            if date_col in df.columns:
                df[date_col] = pd.to_datetime(df[date_col])
                df = df.set_index(date_col)
            if src == 'csv_column':
                col = how.get('column') or param(how.get('column_param', ''))
                if col not in df.columns:
                    fail(f"Column '{col}' not in {raw}; available: {list(df.columns)}")
                args[name] = df[col].astype(float) if how.get('as') != 'array' else df[col].astype(float).to_numpy()
            else:
                args[name] = df
        elif src == 'json':
            args[name] = json.loads(Path(raw).read_text(encoding='utf-8'))
        elif src == 'netcdf':
            import xarray as xr
            args[name] = xr.open_dataset(raw)
        elif src == 'path':
            args[name] = raw
        else:
            fail(f"Unknown input source '{src}' for '{name}'")
    return args


def load_function():
    file = SOURCE_ROOT / MODULE
    # Inside a package (__init__.py up the tree): import by dotted name so the
    # package's relative imports work. Otherwise load the file directly.
    parts, parent = [file.stem], file.parent
    while (parent / '__init__.py').exists() and parent != SOURCE_ROOT.parent:
        parts.insert(0, parent.name)
        parent = parent.parent
    if len(parts) > 1:
        sys.path.insert(0, str(parent))
        mod = importlib.import_module('.'.join(p for p in parts if p != '__init__'))
    else:
        sys.path.insert(0, str(SOURCE_ROOT))
        sys.path.insert(0, str(file.parent))
        spec = importlib.util.spec_from_file_location(file.stem, file)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    obj = mod
    for part in FUNCTION.split('.'):
        obj = getattr(obj, part)
    return obj


def scalar(v):
    try:
        import numpy as np
        if isinstance(v, np.generic):
            return v.item()
    except ImportError:
        pass
    return v if isinstance(v, (int, float, str, bool)) or v is None else None


def emit_output(result):
    import pandas as pd
    name = OUTPUT.get('name') or FUNCTION.split('.')[-1]
    res = {'outputs': [], 'metrics': {}, 'tables': [], 'figures': []}
    units = OUTPUT.get('units', {})

    def table(df, tname):
        f = out(f'{tname}.csv')
        df.to_csv(f)
        res['outputs'].append(f)
        entry = {'id': tname, 'file': f, 'caption': OUTPUT.get('caption'), 'columns': [str(c) for c in df.reset_index().columns]}
        if len(df) <= 60:
            entry['rows'] = json.loads(df.reset_index().to_json(orient='values', date_format='iso'))
        res['tables'].append(entry)

    def handle(value, key):
        s = scalar(value)
        if s is not None and not isinstance(value, (list, tuple, dict)):
            res['metrics'][key] = {'value': s, 'units': units.get(key)}
            return
        if isinstance(value, pd.DataFrame):
            table(value, key)
        elif isinstance(value, pd.Series):
            table(value.to_frame(name=value.name or key), key)
        elif isinstance(value, dict):
            for k, v in value.items():
                handle(v, f'{key}.{k}' if key != name else str(k))
        elif isinstance(value, (list, tuple)) and all(scalar(v) is not None for v in value) and len(value) <= 20:
            for i, v in enumerate(value):
                res['metrics'][f'{key}[{i}]'] = {'value': scalar(v), 'units': None}
        else:
            try:
                import matplotlib.figure
                if isinstance(value, matplotlib.figure.Figure):
                    f = out(f'{key}.png')
                    value.savefig(f, dpi=150, bbox_inches='tight')
                    res['outputs'].append(f)
                    res['figures'].append({'file': f, 'caption': OUTPUT.get('caption')})
                    return
            except ImportError:
                pass
            try:
                import xarray as xr
                if isinstance(value, (xr.Dataset, xr.DataArray)):
                    f = out(f'{key}.nc')
                    value.to_netcdf(f)
                    res['outputs'].append(f)
                    return
            except ImportError:
                pass
            try:
                import numpy as np
                arr = np.asarray(value)
                if arr.ndim in (1, 2) and arr.dtype.kind in 'fiub':
                    table(pd.DataFrame(arr), key)
                    return
            except Exception:
                pass
            f = out(f'{key}.json')
            Path(f).write_text(json.dumps(value, default=str, indent=1), encoding='utf-8')
            res['outputs'].append(f)

    handle(result, name)
    if len(res['metrics']) > 40:
        res['metrics'] = dict(list(res['metrics'].items())[:40])
    if res['outputs']:
        res['output_file'] = res['outputs'][0]
    return res


def main():
    emit(type='start', message=f'{MODULE}:{FUNCTION}')
    args = build_inputs()
    ns = {'args': args, 'inputs': args, 'param': param, 'result': None}
    if GLUE_PRE:
        exec(GLUE_PRE, ns)
        args = ns['args']
    fn = load_function()
    result = fn(**args)
    if GLUE_POST:
        ns['result'] = result
        exec(GLUE_POST, ns)
        result = ns['result']
    payload = emit_output(result)
    payload['source'] = {'module': MODULE, 'function': FUNCTION}
    complete(payload)


if __name__ == '__main__':
    try:
        main()
    except _Done:
        pass
    except SystemExit:
        raise
    except Exception as e:
        import traceback
        fail(f'{type(e).__name__}: {e}\\n' + traceback.format_exc(limit=3)[-1200:])
`;

/**
 * Generate skills from an agent's mapping of source functions to capabilities.
 * Each entry: { id, capability (string|array), function: "<module path>:<function>",
 *   inputs: { <arg>: { from: param|csv|csv_column|json|netcdf|path|constant, param?, type?, column?, value?, optional?, default? } },
 *   output?: { name?, caption?, units? }, glue?: { pre?, post? },
 *   description?, method?, methodsText?, references?: [bib keys], packages?: [pip names], timeoutMs? }
 */
/**
 * Draft an input mapping from a Python signature so the agent only reviews it:
 * arrays/Series → a column of a table file (param `file`, column chosen by
 * `<arg>_col`), DataFrame → a table file, xarray → NetCDF, path-like names →
 * a path, scalars → typed parameters with their defaults.
 */
export function draftInputs(sig) {
  const inner = String(sig || '').replace(/\s*->.*$/, '').replace(/^\(|\)$/g, '');
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of inner) {
    if ('([{'.includes(ch)) depth += 1;
    if (')]}'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const inputs = {};
  for (const raw of parts.map((x) => x.trim()).filter(Boolean)) {
    if (raw === '/' || raw === '*' || raw.startsWith('*')) continue;
    const m = raw.match(/^([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*(?:=\s*(.+))?$/);
    if (!m || m[1] === 'self') continue;
    const [, name, annRaw = '', defRaw] = m;
    const ann = annRaw.toLowerCase();
    let how;
    if (/ndarray|array|list\[float|sequence/.test(ann)) how = { from: 'csv_column', param: 'file', column_param: `${name}_col`, as: 'array' };
    else if (/series/.test(ann)) how = { from: 'csv_column', param: 'file', column_param: `${name}_col` };
    else if (/dataframe/.test(ann)) how = { from: 'csv', param: name };
    else if (/dataset|dataarray|xr\./.test(ann)) how = { from: 'netcdf', param: name };
    else if (/(path|file|dir)/.test(name.toLowerCase()) || /path/.test(ann)) how = { from: 'path', param: name };
    else if (/int|float/.test(ann)) how = { from: 'param', param: name, type: 'number' };
    else if (/bool/.test(ann)) how = { from: 'param', param: name, type: 'boolean' };
    else how = { from: 'param', param: name, type: 'string' };
    if (defRaw !== undefined) {
      const d = defRaw.trim();
      const value = d === 'None' ? null : d === 'True' ? true : d === 'False' ? false
        : /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(d) ? Number(d) : d.replace(/^['"]|['"]$/g, '');
      if (value === null) how.optional = true; else how.default = value;
      if (how.type === 'string' && !annRaw && typeof value === 'number') how.type = 'number';
      if (how.type === 'string' && !annRaw && typeof value === 'boolean') how.type = 'boolean';
    }
    inputs[name] = how;
  }
  return inputs;
}

/** Imports, constants, functions and classes of a notebook as <root>/.hydroclaw-nb/<name>.py. */
async function notebookModule(root, notebook) {
  const rel = path.posix.join('.hydroclaw-nb', `${path.basename(notebook, '.ipynb').replace(/[^\w]/g, '_')}.py`);
  const py = await getPythonBin();
  const r = await run(py, ['-c', [
    'import ast, json, sys, pathlib',
    'nb = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8-sig"))',
    'src = []',
    'for c in nb.get("cells", []):',
    '    if c.get("cell_type") != "code": continue',
    '    s = c.get("source", ""); s = "".join(s) if isinstance(s, list) else s',
    '    src += [l for l in s.splitlines() if not l.lstrip().startswith(("%", "!"))] + [""]',
    'tree = ast.parse("\\n".join(src))',
    'keep = (ast.Import, ast.ImportFrom, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)',
    'const = lambda n: isinstance(n, ast.Assign) and all(isinstance(t, ast.Name) and t.id.isupper() for t in n.targets)',
    'body = [n for n in tree.body if isinstance(n, keep) or const(n)]',
    'out = pathlib.Path(sys.argv[2]); out.parent.mkdir(parents=True, exist_ok=True)',
    'out.write_text("# Definitions from " + sys.argv[3] + " (generated by HydroClaw; analysis cells omitted).\\n" + ast.unparse(ast.Module(body=body, type_ignores=[])) + "\\n", encoding="utf-8")',
  ].join('\n'), path.join(root, notebook), path.join(root, rel), notebook]);
  if (!r.ok) throw new Error(`Could not extract definitions from ${notebook}: ${r.stderr.slice(-300)}`);
  return rel;
}

export async function registerSkills(projectPath, sourceId, entries) {
  const { meta, index, root } = await loadSource(sourceId);
  if (!Array.isArray(entries) || !entries.length) throw new Error('skills must be a non-empty array');
  const created = [];
  for (const e of entries) {
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(e.id || '')) throw new Error(`skill id '${e.id}' must be lowercase letters, digits and hyphens`);
    if (await loadSkillManifest(e.id)) throw new Error(`skill id '${e.id}' already exists in the core or user library; choose another id`);
    const [modulePath, fnName] = String(e.function || '').split(':');
    const mod = index.modules.find((m) => m.module === modulePath);
    if (!mod) throw new Error(`${e.id}: module '${modulePath}' not in source ${sourceId}`);
    const fn = (mod.functions || []).find((f) => f.name === fnName);
    if (!fn) throw new Error(`${e.id}: function '${fnName}' not in ${modulePath}`);
    if (!/\.(py|ipynb)$/.test(mod.module)) throw new Error(`${e.id}: only Python functions can be induced so far; run R/JS code with run_method`);
    // A notebook's imports and definitions become an importable module; its
    // analysis cells are not run.
    const adapterModule = mod.module.endsWith('.ipynb') ? await notebookModule(root, mod.module) : modulePath;

    const drafted = !e.inputs;
    const inputs = e.inputs || draftInputs(fn.sig);
    const required = Object.entries(inputs).filter(([, h]) => h.from !== 'constant' && !h.optional && !('default' in h)).flatMap(([n, h]) => [h.param || n, ...(h.column_param ? [h.column_param] : [])]);
    const optional = Object.entries(inputs).filter(([, h]) => h.from !== 'constant' && (h.optional || 'default' in h)).map(([n, h]) => h.param || n);
    const thirdParty = [...new Set([...(mod.third_party || []), 'pandas'])];
    const dir = path.join(projectSkillsDir(projectPath), e.id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'run.py'), ADAPTER({
      sourceId, sourceRoot: root, origin: meta.origin, commit: meta.commit,
      module: adapterModule, function: fnName, inputs, output: e.output || {}, glue: e.glue,
    }));
    const label = meta.kind === 'repo' ? meta.origin : path.basename(meta.origin);
    const manifest = {
      id: e.id,
      name: e.name || `${fnName} (${path.basename(modulePath)})`,
      description: e.description || fn.doc || `${fnName} from ${label}`,
      version: '1.0.0',
      runtime: 'python',
      entrypoint: 'run.py',
      requiredRuntimePackages: thirdParty,
      // A package source installs its own pinned release, which brings its declared dependencies.
      installPackages: e.packages || (meta.kind === 'package' ? [`${meta.package}==${meta.version}`] : thirdParty.map((p) => PIP_NAME[p] || p)),
      timeoutMs: e.timeoutMs || 3600000,
      params: { required: [...new Set(required)], optional: [...new Set([...optional, 'output_dir'])] },
      capabilities: Array.isArray(e.capability) ? e.capability : [e.capability].filter(Boolean),
      method: e.method || `${fnName}${fn.sig} from ${label}`,
      references: e.references || [],
      methodsText: e.methodsText || `${e.description || fnName} was computed with \`${fnName}\` from ${label} (commit ${String(meta.commit).slice(0, 12)})${(e.references || []).length ? ` [${e.references.map((r) => `@${r}`).join('; ')}]` : ''}.`,
      status: 'induced',
      curation: null,
      source: { type: meta.kind, repo: meta.kind === 'repo' ? meta.origin : null, path: meta.kind === 'local' ? meta.origin : null, listing: meta.kind === 'hydroapp' ? meta.origin : null, sourceId, commit: meta.commit, module: modulePath, function: fnName, line: fn.line, license: meta.license, doi: meta.doi },
      inducedAt: new Date().toISOString(),
      tags: ['induced'],
      domain: e.domain || 'hydrology',
    };
    // Why this function implements its capability (curation.js): kept with the
    // skill so the choice can be audited and reported.
    if (manifest.capabilities[0]) {
      const { curationRecord } = await import('./curation.js');
      manifest.curation = await curationRecord({ projectPath, capability: manifest.capabilities[0], sourceId, module: modulePath, fnName }).catch(() => null);
    }
    await fs.writeFile(path.join(dir, 'skill.json'), JSON.stringify(manifest, null, 2));
    const cur = manifest.curation;
    created.push({
      id: e.id, capability: manifest.capabilities, function: `${modulePath}:${fnName}${fn.sig}`, params: manifest.params, status: 'induced',
      ...(cur ? { curation: { score: cur.score, scores: cur.scores, ...(cur.warning ? { warning: cur.warning } : {}) } } : {}),
      ...(drafted ? { inputsDrafted: inputs, note: 'Inputs drafted from the signature; re-register with inputs to change them.' } : {}),
    });
  }
  return { source: sourceId, commit: meta.commit, created };
}

// ── References and validation ────────────────────────────────────────────────
const refsFile = (projectPath) => path.join(projectPath, '.hydroclaw', 'references.json');

/** Published values to reproduce: [{id, label, value, units?, source? ("Table 2"), rel?, abs?}] merged by id. */
export async function setReferences(projectPath, refs) {
  const prev = (await readJson(refsFile(projectPath), {})).references || [];
  const map = new Map(prev.map((r) => [r.id, r]));
  for (const r of refs || []) {
    if (!r.id || typeof r.value !== 'number') throw new Error('each reference needs id and a numeric value');
    map.set(r.id, { ...(map.get(r.id) || {}), ...r });
  }
  await fs.mkdir(path.dirname(refsFile(projectPath)), { recursive: true });
  const references = [...map.values()];
  await fs.writeFile(refsFile(projectPath), JSON.stringify({ references }, null, 2));
  return references;
}

export async function getReferences(projectPath) {
  return (await readJson(refsFile(projectPath), {})).references || [];
}

const lookup = (obj, dotted) => dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * Run a skill and compare its outputs with expected values.
 * expect: [{ path: 'metrics.pbias.value' | 'q100_cfs' ..., ref?: <reference id>, value?, rel?, abs?, label? }]
 * Default tolerance: 1% relative. All pass → status "validated".
 */
export async function validateSkill(projectPath, skillId, { params = {}, expect = [] }) {
  const manifest = await loadSkillManifest(skillId, projectPath);
  if (!manifest) throw new Error(`No skill '${skillId}'`);
  const refs = new Map((await getReferences(projectPath)).map((r) => [r.id, r]));
  const run = await runSkillOnce({ skillId, payload: params, projectPath, via: 'validation' });
  if (!run.ok) return { ok: false, skill: skillId, error: run.error, stderrTail: run.stderrTail };
  const checks = expect.map((x) => {
    const ref = x.ref ? refs.get(x.ref) : null;
    const want = ref ? ref.value : x.value;
    let got = lookup(run.result, x.path);
    if (got && typeof got === 'object' && 'value' in got) got = got.value;
    const rel = x.rel ?? ref?.rel ?? 0.01;
    const abs = x.abs ?? ref?.abs ?? 0;
    const tol = Math.max(abs, rel * Math.abs(want ?? 0));
    const pass = typeof got === 'number' && typeof want === 'number' && Math.abs(got - want) <= tol;
    return { label: x.label || ref?.label || x.path, path: x.path, ref: x.ref || null, expected: want, got: got ?? null, tolerance: tol, pass };
  });
  const passed = checks.filter((c) => c.pass).length;
  const allPass = checks.length > 0 && passed === checks.length;
  const record = {
    against: refs.size && expect.some((x) => x.ref) ? 'published reference values (references.json)' : 'expected values supplied at validation',
    dataset: Object.entries(params).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${v}`).join(', ').slice(0, 300),
    metric: checks.map((c) => c.label).join('; ').slice(0, 300),
    result: allPass ? 'pass' : 'fail',
    value: `${passed} of ${checks.length} within tolerance`,
    date: new Date().toISOString().slice(0, 10),
    provenance: run.provenanceFile,
  };
  const dir = path.join(projectPath, '.hydroclaw', 'validations');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${skillId}_${Date.now()}.json`), JSON.stringify({ skill: skillId, record, checks }, null, 2));
  if (manifest._scope !== 'core') {
    const file = path.join(manifest._dir, 'skill.json');
    const m = JSON.parse(await fs.readFile(file, 'utf8'));
    m.validation = record;
    if (allPass && m.status === 'induced') m.status = 'validated';
    await fs.writeFile(file, JSON.stringify(m, null, 2));
  }
  return { ok: true, skill: skillId, result: record.result, summary: record.value, checks: checks.filter((c) => !c.pass).concat(checks.filter((c) => c.pass).slice(0, 5)), provenance: run.provenanceFile };
}

/** Copy a validated project skill into the user library so other projects can use it. */
export async function promoteSkill(projectPath, skillId, { force = false } = {}) {
  const manifest = await loadSkillManifest(skillId, projectPath);
  if (!manifest || manifest._scope !== 'project') throw new Error(`'${skillId}' is not a project skill`);
  if (manifest.status !== 'validated' && !force) throw new Error(`'${skillId}' is ${manifest.status}; validate it first (or pass force after the user agrees)`);
  const dest = path.join(USER_SKILLS_DIR, skillId);
  await fs.mkdir(USER_SKILLS_DIR, { recursive: true });
  await fs.cp(manifest._dir, dest, { recursive: true });
  const m = JSON.parse(await fs.readFile(path.join(dest, 'skill.json'), 'utf8'));
  m.promotedAt = new Date().toISOString();
  m.promotedFrom = projectPath;
  await fs.writeFile(path.join(dest, 'skill.json'), JSON.stringify(m, null, 2));
  await fs.rm(manifest._dir, { recursive: true, force: true });
  return { skill: skillId, to: dest, status: m.status };
}
