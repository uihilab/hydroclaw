/**
 * Container engines and the model images the method graph uses (Settings → Environment → Containers).
 *
 * The engine choice and the GPU switch live in ~/.hydroclaw/containers.json; buildSkillEnv passes
 * them to every skill as HYDROCLAW_CONTAINER_ENGINE and HYDROCLAW_CONTAINER_GPU, which
 * run_container() in compute/skills/_shared/hydroclaw.py reads. Fetching runs
 * `python hydroclaw.py stage-image IMAGE` in the background; removing runs `<engine> rmi` or
 * deletes the .sif. Both accept only images listed in the graph, and every process is spawned
 * with an args array, never a shell string.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execFile } from 'child_process';
import { fileURLToPath } from 'url';
import { loadGraph } from './graph.js';
import { getInfra } from './infra.js';
import { venvPythonPath } from '../../scripts/setup-python-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_DIR = path.join(__dirname, '..', '..', 'compute', 'skills', '_shared');
const HYDROCLAW_PY = path.join(SHARED_DIR, 'hydroclaw.py');
const SETTINGS_FILE = path.join(os.homedir(), '.hydroclaw', 'containers.json');

export const ENGINES = ['docker', 'podman', 'apptainer', 'singularity'];
const DAEMON = new Set(['docker', 'podman']);

// ── Settings ─────────────────────────────────────────────────────────────────
export function readContainerSettings() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {}; } catch {}
  return { engine: ENGINES.includes(raw.engine) ? raw.engine : 'auto', gpu: raw.gpu === true };
}

export function writeContainerSettings(body = {}) {
  const cur = readContainerSettings();
  const engine = body.engine ?? cur.engine;
  if (engine !== 'auto' && !ENGINES.includes(engine)) throw new Error(`engine must be auto or one of ${ENGINES.join(', ')}`);
  const next = { engine, gpu: body.gpu === undefined ? cur.gpu : body.gpu === true };
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** The variables run_container() reads, from the saved choice; Automatic sets none. */
export function containerEnv() {
  const s = readContainerSettings();
  const env = {};
  if (s.engine !== 'auto') env.HYDROCLAW_CONTAINER_ENGINE = s.engine;
  if (s.gpu) env.HYDROCLAW_CONTAINER_GPU = '1';
  return env;
}

// ── Engines ──────────────────────────────────────────────────────────────────
function run(bin, args, timeout = 30000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function probeEngine(name) {
  if (DAEMON.has(name)) {
    const r = await run(name, ['version', '--format', name === 'docker' ? '{{.Server.Version}}' : '{{.Version}}']);
    const v = r.stdout.trim().split(/\r?\n/)[0];
    if (r.ok && v) return { name, available: true, version: v };
    const c = await run(name, ['--version']);
    return { name, available: false, note: c.ok ? 'installed, engine not running' : 'not installed' };
  }
  const r = await run(name, ['--version']);
  return r.ok
    ? { name, available: true, version: r.stdout.trim().split(/\r?\n/)[0].replace(/^\S+ version /, '') }
    : { name, available: false, note: 'not installed' };
}

function pickEngine(choice, engines) {
  if (choice !== 'auto') return engines.find((e) => e.name === choice && e.available) || null;
  return engines.find((e) => e.available) || null;
}

// ── Images ───────────────────────────────────────────────────────────────────
/** Every image the method graph uses, with its publisher, size and methods. */
export function graphImages(projectPath) {
  const graph = loadGraph({ projectPath });
  const by = new Map();
  for (const m of Object.values(graph.methods || {})) {
    for (const impl of m.implementations || []) {
      if (impl.runtime !== 'container' || !impl.image) continue;
      const e = by.get(impl.image) || {
        image: impl.image, name: impl.image.split('@')[0], publisher: impl.publisher || null, sizeGB: impl.size_gb ?? null, methods: [],
      };
      if (!e.methods.some((x) => x.id === m.id)) e.methods.push({ id: m.id, label: m.label || m.id });
      by.set(impl.image, e);
    }
  }
  return [...by.values()];
}

/** The graph's own reference for a requested image, or null when the graph does not list it. */
export function graphImageOf(image, projectPath) {
  if (typeof image !== 'string' || !image) return null;
  return graphImages(projectPath).find((e) => e.image === image)?.image || null;
}

function imageDir() {
  return process.env.HYDROCLAW_IMAGE_DIR || path.join(os.homedir(), '.hydroclaw', 'images');
}

// The .sif name run_container() gives an image under Apptainer or Singularity.
function sifPath(image) {
  const name = image.split('@')[0].replace(/[^A-Za-z0-9._-]+/g, '_');
  const digest = image.includes('@sha256:') ? image.split('@sha256:')[1].slice(0, 12) : 'latest';
  return path.join(imageDir(), `${name}_${digest}.sif`);
}

const norm = (ref) => {
  let r = ref.replace(/^docker\.io\//, '').replace(/^library\//, '');
  if (!/:[^/:]+$/.test(r)) r += ':latest';
  return r;
};

async function localImages(engine) {
  if (!DAEMON.has(engine)) return [];
  const r = await run(engine, ['image', 'ls', '--digests', '--format', '{{.Repository}}:{{.Tag}} {{.Digest}} {{.Size}}'], 60000);
  return r.stdout.split(/\r?\n/).filter(Boolean).map((l) => {
    const [ref, digest, ...size] = l.trim().split(' ');
    return { ref, digest: digest && digest !== '<none>' ? digest : null, size: size.join(' ') || null };
  });
}

function matches(local, image) {
  const [ref, digest] = image.split('@');
  return digest ? local.digest === digest : norm(local.ref) === norm(ref);
}

function presence(engine, image, local) {
  if (!engine) return null;
  if (DAEMON.has(engine)) return local.find((l) => matches(l, image)) || null;
  const sif = sifPath(image);
  if (!fs.existsSync(sif)) return null;
  return { sif, size: `${(fs.statSync(sif).size / 1e9).toFixed(2)} GB` };
}

// ── Jobs ─────────────────────────────────────────────────────────────────────
const jobs = new Map();

export function containerJobs() {
  return Object.fromEntries([...jobs].map(([k, j]) => [k, { ...j, now: Date.now() }]));
}

/** Fetch an image in the background with `python hydroclaw.py stage-image IMAGE`. */
export function stageImage(image) {
  const cur = jobs.get(image);
  if (cur?.state === 'running') return cur;
  const job = { image, state: 'running', message: 'Starting', error: null, startedAt: Date.now(), finishedAt: null };
  jobs.set(image, job);
  const py = fs.existsSync(venvPythonPath()) ? venvPythonPath() : process.platform === 'win32' ? 'python' : 'python3';
  const proc = spawn(py, [HYDROCLAW_PY, 'stage-image', image], {
    cwd: SHARED_DIR, windowsHide: true, env: { ...process.env, ...containerEnv(), PYTHONUNBUFFERED: '1' },
  });
  let buf = '';
  let errTail = '';
  let result = null;
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try {
        const o = JSON.parse(line);
        if (o.type === 'progress' && o.message) job.message = o.message;
        else if (o.type === 'error') job.error = o.message || line;
        else if (o.type === 'complete') result = o;
      } catch {}
    }
  });
  proc.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  const finish = (ok, error) => {
    if (job.state !== 'running') return;
    job.state = ok ? 'done' : 'failed';
    job.message = ok ? 'Fetched' : 'Failed';
    if (!ok) job.error = job.error || error;
    job.finishedAt = Date.now();
    getInfra({ refresh: true }).catch(() => {});
  };
  proc.on('error', (e) => finish(false, e.message));
  proc.on('close', (code) => finish(code === 0 && !!result, errTail.trim().split(/\r?\n/).slice(-3).join(' ') || `exited with ${code}`));
  return job;
}

/** Remove an image from this machine: `<engine> rmi` for Docker or Podman, the .sif otherwise. */
export async function removeImage(image) {
  if (jobs.get(image)?.state === 'running') throw new Error('This image is being fetched; wait for it to finish');
  const engines = await Promise.all(ENGINES.map(probeEngine));
  const engine = pickEngine(readContainerSettings().engine, engines)?.name;
  if (!engine) throw new Error('No container engine is usable here');
  if (DAEMON.has(engine)) {
    const local = (await localImages(engine)).filter((l) => matches(l, image));
    if (!local.length) throw new Error(`${image.split('@')[0]} is not on this machine`);
    const [ref, digest] = image.split('@');
    const refs = local.map((l) => l.ref).filter((r) => !r.includes('<none>'));
    refs.push(digest ? `${ref.replace(/:[^/:]+$/, '')}@${digest}` : ref);
    const r = await run(engine, ['rmi', ...new Set(refs)], 300000);
    if ((await localImages(engine)).some((l) => matches(l, image))) {
      throw new Error((r.stderr || r.stdout).trim().slice(-600) || `${engine} rmi failed`);
    }
  } else {
    const sif = sifPath(image);
    if (!fs.existsSync(sif)) throw new Error(`${path.basename(sif)} is not in ${imageDir()}`);
    fs.unlinkSync(sif);
  }
  jobs.delete(image);
  getInfra({ refresh: true }).catch(() => {});
  return { engine, image, removed: true };
}

/** Everything the Containers panel shows. */
export async function containersOverview(projectPath) {
  const settings = readContainerSettings();
  const engines = await Promise.all(ENGINES.map(probeEngine));
  const engine = pickEngine(settings.engine, engines);
  const local = engine ? await localImages(engine.name) : [];
  const images = graphImages(projectPath).map((e) => {
    const hit = presence(engine?.name, e.image, local);
    return { ...e, present: !!hit, localSize: hit?.size || null };
  });
  return { settings, engines, engine, imageDir: imageDir(), images, jobs: containerJobs() };
}
