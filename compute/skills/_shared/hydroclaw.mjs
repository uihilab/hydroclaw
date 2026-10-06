// compute/skills/_shared/hydroclaw.mjs
// Helpers for method scripts run by hydro-run-node: inputs(), out(name),
// emit(fields), complete(result), fail(message), writeJson(path, value),
// and hydrolang() — the vendored HydroLang library (hydrolang/hydro.js).
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function emit(fields) {
  process.stdout.write(`${JSON.stringify(fields)}\n`);
}

export function fail(message) {
  emit({ type: 'error', message: String(message) });
  process.exit(1);
}

export function complete(result = {}) {
  emit({ ...result, type: 'complete' });
  process.exit(0);
}

export function inputs() {
  try {
    return JSON.parse(process.env.HYDROCLAW_INPUTS || process.env.SKILL_PARAM_INPUTS || '{}');
  } catch {
    return fail('inputs must be a JSON object');
  }
}

export function out(name) {
  const dir = process.env.HYDROCLAW_OUTPUT_DIR || 'Analysis/outputs';
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

export async function writeJson(file, value) {
  await fs.promises.writeFile(file, JSON.stringify(value, null, 2));
}

let _hydro;
export async function hydrolang() {
  if (!_hydro) {
    const { default: Hydrolang } = await import(pathToFileURL(path.join(REPO_ROOT, 'hydrolang', 'hydro.js')).href);
    _hydro = new Hydrolang({ includeVisuals: false, cache: false });
  }
  return _hydro;
}
