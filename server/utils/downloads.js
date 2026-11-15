/**
 * server/utils/downloads.js
 *
 * The data a study downloaded: each request's folder under Data/ that holds a
 * dataset.json. How much of it is on this computer, removing its files while
 * keeping the request (dataset.json keeps the versions and their checksums and
 * gains files_removed_at, so a plan fetches it again when it needs it), and the
 * study's choice to keep downloads or remove them after each run, stored in
 * <study>/.hydroclaw/settings.json as { downloads: 'keep' | 'remove_after_run' }.
 * Nothing outside <study>/Data is read for sizes or removed.
 */
import { promises as fs } from 'fs';
import path from 'path';

export const DOWNLOAD_CHOICES = ['keep', 'remove_after_run'];
const settingsFile = (projectPath) => path.join(projectPath, '.hydroclaw', 'settings.json');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** The study's downloads choice; chosen is false while the user has not made one. */
export async function downloadsSetting(projectPath) {
  const s = await readJson(settingsFile(projectPath), {}) || {};
  const chosen = DOWNLOAD_CHOICES.includes(s.downloads);
  return { downloads: chosen ? s.downloads : 'keep', chosen };
}

export async function setDownloadsSetting(projectPath, value) {
  if (!DOWNLOAD_CHOICES.includes(value)) throw new Error(`downloads must be one of: ${DOWNLOAD_CHOICES.join(', ')}`);
  const file = settingsFile(projectPath);
  const s = await readJson(file, {}) || {};
  s.downloads = value;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(s, null, 2)}\n`);
  return downloadsSetting(projectPath);
}

/** Every folder under <study>/Data that holds a dataset.json (a downloaded request); nested folders below one are part of it. */
async function findDatasets(projectPath) {
  const data = path.resolve(projectPath, 'Data');
  const out = [];
  const walk = async (dir, depth) => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    if (entries.some((e) => e.isFile() && e.name === 'dataset.json')) { out.push(dir); return; }
    if (depth >= 4) return;
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) await walk(path.join(dir, e.name), depth + 1);
  };
  await walk(data, 0);
  return out.filter((d) => d !== data);
}

/** Bytes and files of a dataset folder, its dataset.json left out. Links are not followed. */
async function sizeOf(dir) {
  let bytes = 0;
  let files = 0;
  const walk = async (d, top) => {
    for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (top && e.name === 'dataset.json') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p, false);
      else if (e.isFile()) {
        files += 1;
        bytes += (await fs.lstat(p).catch(() => ({ size: 0 }))).size;
      }
    }
  };
  await walk(dir, true);
  return { bytes, files };
}

const relOf = (projectPath, dir) => path.relative(path.resolve(projectPath), dir).split(path.sep).join('/');

/** A dataset folder given relative to the study (Data/<request>), resolved only when it stays inside <study>/Data. */
async function datasetDirOf(projectPath, folder) {
  const data = path.resolve(projectPath, 'Data');
  const dir = path.resolve(projectPath, String(folder || ''));
  if (!dir.startsWith(data + path.sep)) return null;
  const [realData, realDir] = await Promise.all([fs.realpath(data).catch(() => null), fs.realpath(dir).catch(() => null)]);
  if (!realData || !realDir || !realDir.startsWith(realData + path.sep)) return null;
  return dir;
}

/** Whether a dataset's files were removed and not fetched again (its dataset.json has files_removed_at). */
export async function filesRemoved(projectPath, folder) {
  const dir = await datasetDirOf(projectPath, folder);
  if (!dir) return false;
  const doc = await readJson(path.join(dir, 'dataset.json'), null);
  return !!doc?.files_removed_at;
}

/** Each downloaded dataset with its size, file count and whether its files are present, and the study total. */
export async function listDownloads(projectPath) {
  const datasets = [];
  for (const dir of await findDatasets(projectPath)) {
    const doc = await readJson(path.join(dir, 'dataset.json'), {}) || {};
    const { bytes, files } = await sizeOf(dir);
    const cur = (doc.versions || []).find((v) => v.version === doc.current) || (doc.versions || [])[(doc.versions || []).length - 1];
    const expected = Object.keys(cur?.files || {});
    const present = expected.length
      ? (await Promise.all(expected.map((n) => fs.stat(path.join(dir, n)).then((s) => s.isFile(), () => false)))).every(Boolean)
      : files > 0;
    datasets.push({
      folder: relOf(projectPath, dir), id: doc.id || path.basename(dir), source: doc.source || null, request: doc.request || null,
      version: doc.current || null, bytes, files, present, filesRemovedAt: doc.files_removed_at || null, usedBy: doc.usedBy || [],
    });
  }
  datasets.sort((a, b) => b.bytes - a.bytes || a.folder.localeCompare(b.folder));
  return {
    ...(await downloadsSetting(projectPath)),
    totalBytes: datasets.reduce((s, d) => s + d.bytes, 0),
    totalFiles: datasets.reduce((s, d) => s + d.files, 0),
    count: datasets.length,
    datasets,
  };
}

/**
 * Remove the data files of the given datasets (folders relative to the study,
 * or 'all'), keeping each dataset.json with its versions and checksums and
 * marking it files_removed_at.
 */
export async function removeDownloads(projectPath, folders = 'all') {
  const known = await findDatasets(projectPath);
  let targets;
  if (folders === 'all') targets = known;
  else {
    if (!Array.isArray(folders) || !folders.length) throw new Error("folders must be a list of Data/<request> folders, or 'all'");
    targets = [];
    for (const f of folders) {
      const dir = await datasetDirOf(projectPath, f);
      if (!dir || !known.includes(dir)) throw new Error(`${f} is not a downloaded dataset folder inside Data/`);
      targets.push(dir);
    }
  }
  const removed = [];
  let freed = 0;
  for (const dir of [...new Set(targets)]) {
    const { bytes, files } = await sizeOf(dir);
    if (!files) continue;
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.name === 'dataset.json') continue;
      await fs.rm(path.join(dir, e.name), { recursive: true, force: true });
    }
    const file = path.join(dir, 'dataset.json');
    const doc = await readJson(file, null);
    if (doc) {
      doc.files_removed_at = new Date().toISOString();
      await fs.writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
    }
    removed.push({ folder: relOf(projectPath, dir), bytes, files });
    freed += bytes;
  }
  return { removed, freedBytes: freed };
}

/** After a completed run: when the study removes downloads after each run, remove the files of the datasets the run used. */
export async function removeAfterRun(projectPath, folders) {
  if ((await downloadsSetting(projectPath)).downloads !== 'remove_after_run') return null;
  const known = new Set((await findDatasets(projectPath)).map((d) => relOf(projectPath, d)));
  const used = [...new Set(folders)].filter((f) => known.has(f));
  return used.length ? removeDownloads(projectPath, used) : null;
}
