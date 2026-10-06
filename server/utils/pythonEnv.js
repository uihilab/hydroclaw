/**
 * server/utils/pythonEnv.js
 * ──────────────────────────
 * Resolves which Python interpreter compute skills should run under.
 * Prefers the isolated venv at compute/.venv/ (see scripts/setup-python-env.js),
 * bootstrapping it lazily and once per server process the first time a Python
 * skill actually needs to run — so isolation is automatic, not a manual step.
 * Falls back to whatever's on system PATH only if bootstrap itself fails.
 */
import { ensurePythonEnv } from '../../scripts/setup-python-env.js';

let _bootstrapPromise = null;

function systemPythonBin() {
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * Returns the Python binary path to use for skill execution. Safe to call
 * concurrently — bootstrap only ever runs once per process.
 */
export async function getPythonBin() {
  if (!_bootstrapPromise) {
    _bootstrapPromise = ensurePythonEnv({ log: (...args) => console.log(...args) }).then((result) => {
      if (!result.ok) {
        console.warn(`[pythonEnv] ${result.error} — falling back to system Python on PATH.`);
        return systemPythonBin();
      }
      return result.pythonBin;
    });
  }
  return _bootstrapPromise;
}
