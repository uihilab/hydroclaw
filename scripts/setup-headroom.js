#!/usr/bin/env node
/**
 * Install Headroom (context compression for the agents) into compute/.headroom, its own Python
 * environment apart from the methods' compute/.venv. Needs Python 3.11 or later.
 *   node scripts/setup-headroom.js            install or update
 *   HEADROOM_VERSION=0.44.0 node scripts/...  pin another release
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENV = path.join(ROOT, 'compute', '.headroom');
const VERSION = process.env.HEADROOM_VERSION || '0.44.0';
const win = process.platform === 'win32';
const venvPython = win ? path.join(VENV, 'Scripts', 'python.exe') : path.join(VENV, 'bin', 'python');

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

function findPython() {
  for (const c of [process.env.HEADROOM_PYTHON, win ? 'python' : 'python3', 'python3.13', 'python3.12', 'python3.11', 'python'].filter(Boolean)) {
    const r = spawnSync(c, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8', windowsHide: true });
    const v = (r.stdout || '').trim();
    if (r.status === 0 && /^3\.(1[1-9]|[2-9]\d)$/.test(v)) return c;
  }
  return null;
}

try {
  if (!fs.existsSync(venvPython)) {
    const py = findPython();
    if (!py) throw new Error('Headroom needs Python 3.11 or later on PATH (or set HEADROOM_PYTHON)');
    console.log(`Creating ${path.relative(ROOT, VENV)} with ${py}`);
    run(py, ['-m', 'venv', VENV]);
  }
  console.log(`Installing headroom-ai[proxy]==${VERSION} (about 800 MB)`);
  run(venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', `headroom-ai[proxy]==${VERSION}`]);
  console.log('Headroom is installed. HydroClaw starts its proxy with the server and routes Claude and Codex through it; Settings → Environment → Context compression turns it off.');
} catch (e) {
  console.error(`Headroom setup failed: ${e.message}`);
  process.exit(1);
}
