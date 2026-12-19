/**
 * server/utils/infra.js
 * ─────────────────────
 * What this machine can run: interpreters (Python venv, Node, R), document
 * tooling (Quarto, pandoc, TeX), Docker, and which data-service credentials
 * are configured. Tool ranking and plan previews use this so HydroClaw only
 * recommends what can actually run here, and says what to install otherwise.
 *
 * Credentials are detected by presence only; no secret value is read into
 * memory beyond checking which host a .netrc entry is for.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { venvPythonPath } from '../../scripts/setup-python-env.js';
import { findRscript, R_LIB_DIR } from '../../scripts/setup-r-env.js';

const CACHE_MS = 5 * 60 * 1000;
let _cache = null;

function version(bin, args = ['--version']) {
  return new Promise((resolve) => {
    let out = '';
    let proc;
    try {
      proc = spawn(bin, args, { stdio: 'pipe', shell: false });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => { try { proc.kill(); } catch {} resolve(null); }, 8000);
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out.trim().split(/\r?\n/)[0] : null); });
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

async function firstWorking(candidates, args) {
  for (const bin of candidates.filter(Boolean)) {
    const v = await version(bin, args);
    if (v) return { bin, version: v };
  }
  return null;
}

// Every line a command prints, or null when it fails (used for the local image list).
function lines(bin, args) {
  return new Promise((resolve) => {
    let out = '';
    let proc;
    try {
      proc = spawn(bin, args, { stdio: 'pipe', shell: false });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => { try { proc.kill(); } catch {} resolve(null); }, 8000);
    proc.stdout.on('data', (d) => { out += d; });
    proc.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out.split(/\r?\n/).filter(Boolean) : null); });
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

function winCandidates(...rel) {
  if (process.platform !== 'win32') return [];
  const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'), 'C:\\Program Files', process.env.APPDATA];
  return roots.filter(Boolean).flatMap((r) => rel.map((p) => path.join(r, p)));
}

function netrcHasHost(host) {
  for (const name of ['.netrc', '_netrc']) {
    const p = path.join(os.homedir(), name);
    try {
      if (fs.readFileSync(p, 'utf8').split(/\s+/).includes(host)) return true;
    } catch {}
  }
  return false;
}

function countRPackages() {
  try {
    return fs.readdirSync(R_LIB_DIR).filter((d) => !d.startsWith('00')).length;
  } catch {
    return 0;
  }
}

async function probe() {
  const venv = venvPythonPath();
  const venvVersion = fs.existsSync(venv) ? await version(venv) : null;
  const sysPython = venvVersion ? null : await firstWorking([process.platform === 'win32' ? 'python' : 'python3']);
  const rscript = await findRscript();
  const rVersion = rscript ? await version(rscript) : null;
  // A compiler toolchain decides whether R packages without a binary (e.g. USGS peakfqr) can be installed at all;
  // on Windows that is Rtools (its make), elsewhere make and a C/Fortran compiler.
  const rtoolsMake = process.platform === 'win32'
    ? Object.keys(process.env).filter((k) => /^RTOOLS\d*_HOME$/i.test(k)).map((k) => path.join(process.env[k], 'usr', 'bin', 'make.exe'))
      .concat(['C:\\rtools45\\usr\\bin\\make.exe', 'C:\\rtools44\\usr\\bin\\make.exe', 'C:\\rtools43\\usr\\bin\\make.exe'])
    : [];
  const make = await firstWorking(['make', ...rtoolsMake], ['--version']);

  const quarto = await firstWorking(['quarto', ...winCandidates('Quarto\\bin\\quarto.exe')]);
  const pandoc = await firstWorking(['pandoc', ...winCandidates('Pandoc\\pandoc.exe', 'Quarto\\bin\\tools\\pandoc.exe')]);
  const tex = await firstWorking(['xelatex', 'pdflatex', ...winCandidates('TinyTeX\\bin\\windows\\xelatex.exe', 'TinyTeX\\bin\\win32\\xelatex.exe')]);
  const docker = await firstWorking(['docker']);
  // The client alone runs nothing: the engine must answer too. Podman when Docker's engine does not
  // answer; Apptainer or Singularity (no daemon) otherwise, as run_container() chooses.
  const engine = docker ? await version('docker', ['version', '--format', '{{.Server.Version}}']) : null;
  const podman = engine ? null : await firstWorking(['podman'], ['version', '--format', '{{.Version}}']);
  const hpc = engine || podman ? null : await firstWorking(['apptainer', 'singularity']);
  const engineName = engine ? 'docker' : podman ? 'podman' : hpc ? hpc.bin : null;
  const listing = engineName === 'docker' || engineName === 'podman'
    ? (await lines(engineName, ['image', 'ls', '--digests', '--format', '{{.Repository}}:{{.Tag}} {{.Digest}}'])) || [] : [];
  const images = listing.filter((l) => l && !l.startsWith('<none>'));

  return {
    checkedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    runtimes: {
      python: {
        available: !!(venvVersion || sysPython),
        version: venvVersion || sysPython?.version || null,
        env: venvVersion ? 'private venv (compute/.venv)' : sysPython ? 'system (venv created on first use)' : null,
      },
      node: { available: true, version: `node ${process.version}`, env: 'HydroClaw server' },
      container: {
        available: !!engineName,
        engine: engineName,
        version: engine ? `Docker engine ${engine}` : podman ? `Podman ${podman.version}` : hpc ? hpc.version : null,
        env: engineName ? 'published model images, run with only the step folder mounted' : null,
        install: engineName ? null : docker ? 'start Docker Desktop (the engine is not running)' : 'https://docs.docker.com/get-docker/',
        // "repository:tag digest" for every image on this machine
        images: images.map((l) => { const [ref, digest] = l.split(' '); return { ref, digest: digest && digest !== '<none>' ? digest : null }; }),
      },
      r: {
        available: !!rscript,
        version: rVersion,
        bin: rscript,
        env: rscript ? `private library (compute/.Rlib, ${countRPackages()} packages)` : null,
        install: rscript ? null : 'https://cran.r-project.org',
        buildTools: make
          ? { available: true, bin: make.bin }
          : { available: false, note: 'No compiler toolchain (Rtools/make): R packages that must be built from source (for example USGS peakfqr) cannot be installed here. Use CRAN binaries or a method in HydroClaw\'s library; do not try to compile.' },
      },
    },
    tools: {
      quarto: quarto ? { available: true, version: quarto.version } : { available: false, install: 'https://quarto.org/docs/get-started/' },
      pandoc: pandoc ? { available: true, version: pandoc.version } : { available: false, note: 'bundled with Quarto' },
      tex: tex ? { available: true, version: tex.version } : { available: false, install: 'quarto install tinytex' },
      docker: docker ? { available: true, version: docker.version } : { available: false },
    },
    credentials: {
      copernicus_cds: fs.existsSync(path.join(os.homedir(), '.cdsapirc')),
      nasa_earthdata: netrcHasHost('urs.earthdata.nasa.gov'),
      noaa_cdo: !!(process.env.NOAA_CDO_TOKEN || process.env.HYDROCLAW_NOAA_CDO_TOKEN),
    },
  };
}

/** Cached machine capabilities; pass { refresh: true } after installing something. */
export async function getInfra({ refresh = false } = {}) {
  if (!refresh && _cache && Date.now() - _cache.at < CACHE_MS) return _cache.value;
  const value = await probe();
  _cache = { at: Date.now(), value };
  return value;
}

/** Whether a runtime name from a skill manifest can run here now, or could after an automatic setup. */
export function runtimeStatus(infra, runtime) {
  const rt = infra.runtimes[runtime];
  if (runtime === 'shell') return { runnable: true };
  if (!rt) return { runnable: false, reason: `unknown runtime '${runtime}'` };
  if (rt.available) return { runnable: true };
  return { runnable: false, reason: `${runtime} is not installed`, install: rt.install || null };
}
