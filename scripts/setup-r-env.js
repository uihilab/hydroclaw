/**
 * scripts/setup-r-env.js
 * ───────────────────────
 * Private R package library for compute skills at compute/.Rlib/, the R
 * counterpart of compute/.venv (scripts/setup-python-env.js). Packages a skill
 * declares in requiredRuntimePackages are installed there from CRAN on first
 * use (binary builds on Windows/macOS), so the user's own R library is never
 * touched.
 *
 * Run directly: `node scripts/setup-r-env.js [pkg ...]`
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..');
export const R_LIB_DIR = path.join(REPO_ROOT, 'compute', '.Rlib');
const CRAN = 'https://cloud.r-project.org';
// Every R skill uses jsonlite through compute/skills/_shared/hydroclaw.R.
const BASE_PACKAGES = ['jsonlite'];

function run(bin, args, env) {
  return new Promise((resolve) => {
    const proc = spawn(bin, args, { stdio: 'pipe', env: env || process.env });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
    proc.on('error', (err) => resolve({ code: -1, stdout: '', stderr: err.message }));
  });
}

function newestRInstall(root) {
  if (!fs.existsSync(root)) return null;
  const versions = fs.readdirSync(root).filter((d) => /^R-\d/.test(d))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions) {
    const bin = path.join(root, v, 'bin', 'Rscript.exe');
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

let _rscript;
/** Rscript path: RSCRIPT_BIN, then PATH, then standard install locations. null if R isn't installed. */
export async function findRscript() {
  if (_rscript !== undefined) return _rscript;
  const candidates = [process.env.RSCRIPT_BIN, 'Rscript'];
  if (process.platform === 'win32') {
    candidates.push(newestRInstall('C:\\Program Files\\R'), newestRInstall(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'R')));
  } else {
    candidates.push('/usr/local/bin/Rscript', '/usr/bin/Rscript', '/opt/homebrew/bin/Rscript',
      '/Library/Frameworks/R.framework/Resources/bin/Rscript');
  }
  for (const c of candidates.filter(Boolean)) {
    const r = await run(c, ['--version']);
    if (r.code === 0) {
      _rscript = c;
      return c;
    }
  }
  _rscript = null;
  return null;
}

/** Environment for spawning R so the private library comes first. */
export function rEnv(base = process.env) {
  return { ...base, R_LIBS_USER: R_LIB_DIR, R_LIBS_SITE: '' };
}

function rString(s) {
  return `'${String(s).replace(/\\/g, '/').replace(/'/g, "\\'")}'`;
}

async function missingPackages(rscript, packages) {
  const expr = `lib <- ${rString(R_LIB_DIR)}; .libPaths(c(lib, .libPaths())); `
    + `p <- c(${packages.map(rString).join(',')}); `
    + `cat(p[!vapply(p, requireNamespace, logical(1), quietly = TRUE)], sep = '\\n')`;
  const r = await run(rscript, ['-e', expr], rEnv());
  if (r.code !== 0) return packages;
  return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

let _installQueue = Promise.resolve();

/**
 * Ensures packages are importable from the private library, installing any
 * missing ones. Installs are serialized so two skills can't race on the
 * same library. Returns { ok, rscript, installed, error? }.
 */
export function ensureRPackages(packages = [], { log = console.log } = {}) {
  const job = _installQueue.then(async () => {
    const rscript = await findRscript();
    if (!rscript) {
      return { ok: false, error: 'R is not installed (Rscript not found). Install R from https://cran.r-project.org or set RSCRIPT_BIN.' };
    }
    fs.mkdirSync(R_LIB_DIR, { recursive: true });
    const wanted = [...new Set([...BASE_PACKAGES, ...packages])];
    const missing = await missingPackages(rscript, wanted);
    if (missing.length === 0) return { ok: true, rscript, installed: [] };

    log(`[setup-r-env] Installing R packages into ${R_LIB_DIR}: ${missing.join(', ')}`);
    const type = process.platform === 'linux' ? 'source' : 'binary';
    const expr = `install.packages(c(${missing.map(rString).join(',')}), lib = ${rString(R_LIB_DIR)}, `
      + `repos = ${rString(CRAN)}, type = ${rString(type)}, quiet = TRUE)`;
    await run(rscript, ['-e', expr], rEnv());
    const still = await missingPackages(rscript, missing);
    if (still.length) {
      return { ok: false, rscript, error: `Could not install R packages: ${still.join(', ')}` };
    }
    log('[setup-r-env] R packages ready.');
    return { ok: true, rscript, installed: missing };
  });
  _installQueue = job.catch(() => {});
  return job;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const result = await ensureRPackages(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exit(1);
}
