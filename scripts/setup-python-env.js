/**
 * scripts/setup-python-env.js
 * ────────────────────────────
 * Creates (if missing) an isolated Python virtual environment for compute
 * skills at compute/.venv/, and installs compute/requirements.txt into it.
 *
 * Run directly: `node scripts/setup-python-env.js`
 * Also invoked lazily and automatically by server/utils/pythonEnv.js the
 * first time a Python skill actually needs to run, so this isn't a manual
 * prerequisite — it's here so it can also be run/inspected standalone.
 *
 * Async/spawn-based (not spawnSync) so a first-time bootstrap — which runs
 * `pip install` and can take tens of seconds — doesn't block the Node event
 * loop (and therefore every other in-flight request) while it happens.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const VENV_DIR = path.join(REPO_ROOT, 'compute', '.venv');
const REQUIREMENTS = path.join(REPO_ROOT, 'compute', 'requirements.txt');

export function venvPythonPath() {
  return process.platform === 'win32'
    ? path.join(VENV_DIR, 'Scripts', 'python.exe')
    : path.join(VENV_DIR, 'bin', 'python');
}

function systemPythonBin() {
  return process.platform === 'win32' ? 'python' : 'python3';
}

function run(bin, args) {
  return new Promise((resolve) => {
    const proc = spawn(bin, args, { stdio: 'pipe' });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => resolve({ code, stderr: stderr.trim() }));
    proc.on('error', (err) => resolve({ code: -1, stderr: err.message }));
  });
}

/**
 * Idempotent: resolves fast if the venv already exists with a working
 * interpreter. Returns { ok, pythonBin, error? }.
 */
export async function ensurePythonEnv({ log = console.log } = {}) {
  const venvPython = venvPythonPath();

  if (fs.existsSync(venvPython)) {
    return { ok: true, pythonBin: venvPython };
  }

  log(`[setup-python-env] Creating isolated Python environment at ${VENV_DIR} ...`);
  const create = await run(systemPythonBin(), ['-m', 'venv', VENV_DIR]);
  if (create.code !== 0) {
    return {
      ok: false,
      error: `Failed to create venv: ${create.stderr || 'unknown error'}. Is Python 3 installed and on PATH?`,
    };
  }

  log('[setup-python-env] Installing compute/requirements.txt ...');
  const upgrade = await run(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
  if (upgrade.code !== 0) {
    log(`[setup-python-env] Warning: pip self-upgrade failed, continuing anyway: ${upgrade.stderr}`);
  }

  const req = await run(venvPython, ['-m', 'pip', 'install', '-r', REQUIREMENTS]);
  if (req.code !== 0) {
    return {
      ok: false,
      error: `Failed to install compute/requirements.txt: ${req.stderr || 'unknown error'}`,
    };
  }

  log('[setup-python-env] Python environment ready.');
  return { ok: true, pythonBin: venvPython };
}

// Allow `node scripts/setup-python-env.js` directly.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const result = await ensurePythonEnv();
  if (!result.ok) {
    console.error(`[setup-python-env] ${result.error}`);
    process.exit(1);
  }
}
