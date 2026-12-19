/**
 * server/utils/sharedDownloads.js
 *
 * Downloads shared between studies. A fetch step's result is keyed by the
 * skill, its entrypoint and its parameters (the swarm cache key, which holds no
 * study path), so the same request made by another study — same gage, product
 * and dates — is answered by copying the files already downloaded instead of
 * calling the data service again. Entries live in ~/.hydroclaw/cache/downloads/
 * <key>/ and are used for HYDROCLAW_DOWNLOAD_TTL_DAYS days (default 30) after
 * retrieval; older ones are fetched again, since services revise data. The
 * reusing study gets its own run record that keeps the original retrieval time,
 * so its methods cite when the data were actually retrieved.
 */
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fingerprintFile } from './skillRunner.js';

async function stableFingerprint(projectPath, value) {
  if (typeof value === 'string' && value.length < 1024) {
    const p = path.isAbsolute(value) ? value : path.join(projectPath, value);
    const fp = await fingerprintFile(p);
    if (fp) return { fp };
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => stableFingerprint(projectPath, v)));
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await stableFingerprint(projectPath, value[k])])));
  }
  return value;
}

/** The step cache key: skill, version, entrypoint and parameters (input files by content, output folder left out). */
export async function cacheKey(manifest, params, projectPath) {
  // A download is the same data whatever the fetch code's retries or messages: it is keyed by the
  // skill's version (bump it when the files a fetch writes change), not by a hash of its code,
  // so editing a fetch skill does not throw away every download made with it.
  const entry = isDownloadManifest(manifest) ? null : await fingerprintFile(path.join(manifest._dir, manifest.entrypoint));
  const { output_dir: _where, ...what } = params || {};
  const material = JSON.stringify({ skill: manifest.id, version: manifest.version, entry, params: await stableFingerprint(projectPath, what) });
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 32);
}

const STORE = path.join(os.homedir(), '.hydroclaw', 'cache', 'downloads');
const ttlDays = () => {
  const n = Number(process.env.HYDROCLAW_DOWNLOAD_TTL_DAYS);
  return Number.isFinite(n) && n >= 0 ? n : 30;
};
const norm = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');
const abs = (projectPath, f) => (path.isAbsolute(f) ? f : path.join(projectPath, f));

/** A step that downloads data: a fetch capability or a hydro-fetch-* skill. */
export function isDownloadStep(task, manifest) {
  return String(task?.capability || '').startsWith('fetch.') || isDownloadManifest(manifest);
}

/** A skill that only downloads: hydro-fetch-* or every capability it declares is fetch.*. */
export function isDownloadManifest(manifest) {
  const caps = (manifest?.capabilities || []).map((c) => String(c?.id || c));
  return /^hydro-fetch-/.test(manifest?.id || '') || (caps.length > 0 && caps.every((c) => c.startsWith('fetch.')));
}

function filesOf(result) {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === 'string') { if (/[\\/]/.test(v) && /\.\w{1,6}$/.test(v)) out.add(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(result);
  return [...out];
}

function swapPaths(value, moves) {
  if (typeof value === 'string') return moves[norm(value)] ?? value;
  if (Array.isArray(value)) return value.map((v) => swapPaths(v, moves));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swapPaths(v, moves)]));
  return value;
}

/**
 * Whether this download is already on disk: the study's step cache entry with its files intact, or a fresh entry in
 * the shared store. For planning (an availability probe need not ask the service again). Never throws.
 */
export async function cachedDownload(projectPath, key) {
  try {
    if (!key) return false;
    if (projectPath) {
      const hit = JSON.parse(await fs.readFile(path.join(projectPath, '.hydroclaw', 'cache', `${key}.json`), 'utf8').catch(() => 'null'));
      if (hit?.result) {
        let intact = true;
        for (const [file, size] of Object.entries(hit.outputs || {})) {
          const st = await fs.stat(abs(projectPath, file)).catch(() => null);
          if (!st || st.size !== size) { intact = false; break; }
        }
        if (intact) return true;
      }
    }
    const entry = JSON.parse(await fs.readFile(path.join(STORE, key, 'entry.json'), 'utf8').catch(() => 'null'));
    return !!entry && Date.now() - Date.parse(entry.retrievedAt) <= ttlDays() * 86400000;
  } catch {
    return false;
  }
}

/** Keep a successful download for other studies. Never throws. */
export async function storeDownload(key, projectPath, result, provenanceFile) {
  try {
    if (!key || !result || result.type === 'error') return;
    const dir = path.join(STORE, key);
    const files = {};
    for (const f of filesOf(result)) {
      const st = await fs.stat(abs(projectPath, f)).catch(() => null);
      if (!st?.isFile()) continue;
      const name = `${Object.keys(files).length}_${path.basename(norm(f))}`;
      await fs.mkdir(path.join(dir, 'files'), { recursive: true });
      await fs.copyFile(abs(projectPath, f), path.join(dir, 'files', name));
      files[norm(f)] = { name, size: st.size };
    }
    if (!Object.keys(files).length) return;
    const record = provenanceFile ? JSON.parse(await fs.readFile(abs(projectPath, provenanceFile), 'utf8').catch(() => 'null')) : null;
    await fs.writeFile(path.join(dir, 'entry.json'), JSON.stringify({
      result, files, record, retrievedAt: record?.finishedAt || new Date().toISOString(),
    }));
  } catch { /* the study's own copy is unaffected */ }
}

/**
 * The same download made earlier by any study, copied into outputDir (or the
 * folder it was first written to) with the result's paths pointed there.
 * Returns { result, provenanceFile, retrievedAt } or null.
 */
export async function takeDownload(key, projectPath, outputDir) {
  try {
    if (!key) return null;
    const dir = path.join(STORE, key);
    const entry = JSON.parse(await fs.readFile(path.join(dir, 'entry.json'), 'utf8'));
    if (Date.now() - Date.parse(entry.retrievedAt) > ttlDays() * 86400000) return null;
    const moves = {};
    for (const [orig, { name, size }] of Object.entries(entry.files || {})) {
      const src = path.join(dir, 'files', name);
      const st = await fs.stat(src).catch(() => null);
      if (!st || st.size !== size) return null;
      const to = outputDir ? `${norm(outputDir)}/${path.basename(orig)}` : orig;
      await fs.mkdir(path.dirname(abs(projectPath, to)), { recursive: true });
      await fs.copyFile(src, abs(projectPath, to));
      moves[orig] = to;
    }
    const result = swapPaths(entry.result, moves);
    const now = new Date().toISOString();
    const rec = {
      ...swapPaths(entry.record || {}, moves),
      startedAt: now,
      finishedAt: now,
      via: 'shared download',
      reusedDownload: { retrievedAt: entry.retrievedAt, note: 'Files copied from an identical earlier request; the data are as retrieved at retrievedAt.' },
      result,
    };
    const runs = path.join(projectPath, '.hydroclaw', 'runs');
    await fs.mkdir(runs, { recursive: true });
    const file = path.join(runs, `${now.replace(/[:.]/g, '-')}_${rec.skill || 'download'}.json`);
    await fs.writeFile(file, JSON.stringify(rec, null, 2));
    return { result, provenanceFile: path.relative(projectPath, file).replace(/\\/g, '/'), retrievedAt: entry.retrievedAt };
  } catch {
    return null;
  }
}
