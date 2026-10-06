/**
 * server/utils/skillRunner.js
 * ────────────────────────────
 * Shared, correct compute-skill execution core, used by BOTH
 * server/routes/hydro-fetch.js (single-skill, SSE-streamed) and
 * server/routes/hydro-swarm.js (multi-task DAG). Each route keeps its own
 * stdout-consumption style (per-line SSE vs. collect-and-parse-last-line)
 * since those genuinely differ, but manifest loading, runtime resolution,
 * pre-flight checks, and env-var building live here exactly once.
 *
 * This exists because the two routes had diverged: hydro-fetch.js never set
 * the SKILL_PARAM_<KEY> env vars that every real Python skill (except the
 * couple using payloadMode:'argv') actually reads its inputs from — only
 * hydro-swarm.js's separate, weaker executor did. That meant single-skill
 * runs through the properly-guarded executor silently ran with no params.
 */
import { spawn, execFile } from 'child_process';
import { promises as fs } from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPythonBin } from './pythonEnv.js';
import { venvPythonPath } from '../../scripts/setup-python-env.js';
import { findRscript, ensureRPackages, rEnv } from '../../scripts/setup-r-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..', '..');
export const SKILLS_DIR = path.join(REPO_ROOT, 'compute', 'skills');
const SHARED_DIR = path.join(SKILLS_DIR, '_shared');

// ── Skill discovery ──────────────────────────────────────────────────────────
export async function loadSkillManifest(skillId) {
  const skillDir = path.join(SKILLS_DIR, skillId);
  const manifestPath = path.join(skillDir, 'skill.json');
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw);
    manifest._dir = skillDir;
    // Apply skill.schema.json's documented defaults. Without this, skills that
    // omit outputMode fell to 'raw', so their result lines never reached the
    // caller as structured events (and every run looked like a success).
    manifest.outputMode ??= 'json-lines';
    manifest.payloadMode ??= 'argv';
    manifest.entrypoint ??= 'run.py';
    return manifest;
  } catch {
    return null;
  }
}

async function exists(p) {
  return fs.access(p).then(() => true).catch(() => false);
}

// Only skills whose entrypoint actually exists are listed — a registered
// skill with a missing script (e.g. hydro-fetch-nldas) would otherwise be
// offered to agents and fail on every call.
export async function listSkills() {
  try {
    const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true });
    const skills = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
      const manifest = await loadSkillManifest(entry.name);
      if (!manifest || !(await exists(path.join(manifest._dir, manifest.entrypoint)))) continue;
      skills.push({
        id: manifest.id,
        name: manifest.name || manifest.id,
        description: manifest.description || '',
        runtime: manifest.runtime,
        version: manifest.version || '1.0',
        singleton: !!manifest.singleton,
        timeoutMs: manifest.timeoutMs || 3600000,
        params: manifest.params || {},
        requiredRuntimePackages: manifest.requiredRuntimePackages || [],
        capabilities: manifest.capabilities || [],
        method: manifest.method || null,
        references: manifest.references || [],
        io: manifest.io || null,
        validation: manifest.validation || null,
        estimatedSeconds: manifest.estimatedSeconds || null,
        tags: manifest.tags || [],
        domain: manifest.domain || null,
        intent: manifest.intent || null,
      });
    }
    return skills;
  } catch {
    return [];
  }
}

// ── Spawn arguments ──────────────────────────────────────────────────────────
// Shared by both executors so a skill gets its payload the same way however
// it's invoked (argv-mode skills like hydro-fetch-aorc got nothing via the
// pipeline executor before).
export function buildSpawnArgs(manifest, payload) {
  const entrypoint = path.join(manifest._dir, manifest.entrypoint);
  const payloadStr = JSON.stringify(payload || {});
  if (manifest.runtime === 'shell') {
    return process.platform === 'win32' ? ['/C', entrypoint, payloadStr] : [entrypoint, payloadStr];
  }
  // R skills read SKILL_PARAM_* only: Rscript on Windows mangles a JSON
  // argument containing newlines or quotes (e.g. a method script).
  const passArgv = manifest.runtime !== 'r' && manifest.payloadMode !== 'stdin' && manifest.payloadMode !== 'env';
  return passArgv ? [entrypoint, payloadStr] : [entrypoint];
}

// ── Provenance ───────────────────────────────────────────────────────────────
// One JSON record per run in <project>/.hydroclaw/runs/: what ran (skill
// version + entrypoint hash + HydroClaw commit), with what (params + input
// file hashes), on what (interpreter), and what it produced (output hashes +
// the skill's own result). This is what a reproducibility claim rests on.
let _gitSha;
async function hydroclawCommit() {
  if (_gitSha !== undefined) return _gitSha;
  _gitSha = await new Promise((resolve) => {
    execFile('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }, (err, out) => resolve(err ? null : out.trim()));
  });
  return _gitSha;
}

async function sha256File(p) {
  try {
    return crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
  } catch {
    return null;
  }
}

function resolveInProject(projectPath, value) {
  if (typeof value !== 'string' || !value || value.length > 1024) return null;
  return path.isAbsolute(value) ? value : path.join(projectPath, value);
}

async function hashReferencedFiles(projectPath, values) {
  const files = {};
  for (const v of values) {
    const p = resolveInProject(projectPath, v);
    if (!p) continue;
    const stat = await fs.stat(p).catch(() => null);
    if (stat?.isFile()) files[v] = await sha256File(p);
  }
  return files;
}

function outputPathsOf(result) {
  if (!result || typeof result !== 'object') return [];
  const paths = [];
  if (typeof result.output_file === 'string') paths.push(result.output_file);
  if (Array.isArray(result.outputs)) paths.push(...result.outputs.filter((o) => typeof o === 'string'));
  return paths;
}

export async function writeProvenance({ projectPath, manifest, payload, bin, runtimeVersion, startedAt, exitCode, result, via }) {
  if (!projectPath) return null;
  try {
    const dir = path.join(projectPath, '.hydroclaw', 'runs');
    await fs.mkdir(dir, { recursive: true });
    const record = {
      skill: manifest.id,
      skillVersion: manifest.version || null,
      entrypointSha256: await sha256File(path.join(manifest._dir, manifest.entrypoint)),
      hydroclawCommit: await hydroclawCommit(),
      runtime: manifest.runtime,
      runtimeVersion: runtimeVersion || null,
      interpreter: bin,
      capabilities: manifest.capabilities || [],
      method: manifest.method || null,
      references: manifest.references || [],
      via,
      startedAt,
      finishedAt: new Date().toISOString(),
      exitCode,
      params: payload,
      inputs: await hashReferencedFiles(projectPath, Object.values(payload || {})),
      outputs: await hashReferencedFiles(projectPath, outputPathsOf(result)),
      result,
    };
    const file = path.join(dir, `${startedAt.replace(/[:.]/g, '-')}_${manifest.id}.json`);
    await fs.writeFile(file, JSON.stringify(record, null, 2), 'utf8');
    return path.relative(projectPath, file).replace(/\\/g, '/');
  } catch (err) {
    console.error(`[skillRunner] Failed to write provenance for '${manifest.id}':`, err.message);
    return null;
  }
}

// ── Claim records ────────────────────────────────────────────────────────────
// Read by the Evaluation tab (src/components/survey/hooks/useEvaluationData.ts)
// and by hydro-paper-reviewer, which checks manuscript claims against them.
export async function persistClaimResult(projectPath, skillId, claimResult, extra = {}) {
  if (!projectPath || !claimResult) return null;
  const claimsDir = path.join(projectPath, 'Simulation', 'analysis', 'claims');
  await fs.mkdir(claimsDir, { recursive: true });
  const ranAt = new Date().toISOString();
  const fileName = `${skillId}_${ranAt.replace(/[:.]/g, '-')}.json`;
  await fs.writeFile(path.join(claimsDir, fileName), JSON.stringify({ skillId, ranAt, claimResult, ...extra }, null, 2), 'utf8');
  return fileName;
}

// ── Parameter binding ────────────────────────────────────────────────────────
// Recipe and pipeline params may reference values that only exist at run
// time: "{steps.fetch.output_file}", "{steps.fetch.site_info.drainage_area_km2}",
// "{steps.fetch.outputs.1}".
// A string that is exactly one reference takes the referenced value's type;
// references inside a longer string are interpolated as text.
const REF = /\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}/g;

function lookup(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function bindStepRefs(value, resultsByStep) {
  const unresolved = [];
  const bind = (v) => {
    if (typeof v === 'string') {
      const whole = v.match(/^\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}$/);
      if (whole) {
        const got = lookup(resultsByStep[whole[1]], whole[2]);
        if (got === undefined) unresolved.push(v);
        return got;
      }
      return v.replace(REF, (m, step, field) => {
        const got = lookup(resultsByStep[step], field);
        if (got === undefined) { unresolved.push(m); return m; }
        return typeof got === 'object' ? JSON.stringify(got) : String(got);
      });
    }
    if (Array.isArray(v)) return v.map(bind);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x)]));
    return v;
  };
  return { value: bind(value), unresolved };
}

// ── Runtime resolution ───────────────────────────────────────────────────────
export async function resolveRuntimeBin(runtime) {
  if (runtime === 'node') return process.execPath;
  if (runtime === 'python') return getPythonBin();
  if (runtime === 'r') return findRscript();
  if (runtime === 'shell') return process.platform === 'win32' ? 'cmd' : 'sh';
  return null;
}

export async function checkRuntime(runtime) {
  const bin = await resolveRuntimeBin(runtime);
  if (!bin) {
    return runtime === 'r'
      ? { ok: false, error: 'R is not installed (Rscript not found)', hint: 'Install R from https://cran.r-project.org or set RSCRIPT_BIN.' }
      : { ok: false, error: `Unknown runtime '${runtime}'` };
  }

  // node is always available (it's this same process's own binary).
  if (runtime === 'node') return { ok: true, bin, version: `node ${process.version}` };

  return new Promise((resolve) => {
    const flag = runtime === 'shell' ? (process.platform === 'win32' ? '/C echo ok' : '-c echo ok') : '--version';
    const args = runtime === 'shell' ? flag.split(' ') : [flag];
    const proc = spawn(bin, args, { stdio: 'pipe', shell: false });
    let out = '';
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('close', (code) => {
      resolve(code === 0
        ? { ok: true, bin, version: out.trim().split('\n')[0] }
        : { ok: false, error: `Runtime '${runtime}' (${bin}) not found or failed: ${out.trim()}` });
    });
    proc.on('error', (err) => resolve({ ok: false, error: err.message }));
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Runtime check timed out' }); }, 5000);
  });
}

// ── Package pre-flight (python) ───────────────────────────────────────────────
export async function checkPythonPackages(bin, packages) {
  if (!packages || packages.length === 0) return { ok: true };

  const script = packages.map((p) => `import ${p.replace(/-/g, '_')}`).join('; ');
  return new Promise((resolve) => {
    const proc = spawn(bin, ['-c', script], { stdio: 'pipe', shell: false });
    let err = '';
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('close', (code) => {
      if (code === 0) return resolve({ ok: true });
      const missing = packages.filter((p) => err.includes(p) || err.includes(p.replace('-', '_')));
      resolve({
        ok: false,
        error: `Missing Python packages: ${(missing.length ? missing : packages).join(', ')}. Run: pip install ${packages.join(' ')}`,
      });
    });
    proc.on('error', (err) => resolve({ ok: false, error: err.message }));
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Package check timed out' }); }, 10000);
  });
}

// ── Package provisioning ──────────────────────────────────────────────────────
// Packages go into HydroClaw's private environments (compute/.venv,
// compute/.Rlib), never the user's global ones. A manifest may list install
// names in installPackages when they differ from import names
// (e.g. python-docx -> docx).
async function pipInstall(bin, packages) {
  return new Promise((resolve) => {
    const proc = spawn(bin, ['-m', 'pip', 'install', '--quiet', ...packages], { stdio: 'pipe' });
    let err = '';
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('close', (code) => resolve({ ok: code === 0, error: err.trim().slice(-800) }));
    proc.on('error', (e) => resolve({ ok: false, error: e.message }));
  });
}

export async function ensureSkillPackages(manifest, bin) {
  const packages = manifest.requiredRuntimePackages || [];
  if (packages.length === 0) return { ok: true };
  if (manifest.runtime === 'r') {
    const r = await ensureRPackages(manifest.installPackages || packages);
    return r.ok ? { ok: true, installed: r.installed } : { ok: false, error: r.error };
  }
  if (manifest.runtime !== 'python') return { ok: true };
  const check = await checkPythonPackages(bin, packages);
  if (check.ok) return check;
  if (path.resolve(bin) !== path.resolve(venvPythonPath())) return check; // never pip into a system Python
  console.log(`[skillRunner] Installing Python packages for '${manifest.id}' into compute/.venv`);
  const install = await pipInstall(bin, manifest.installPackages || packages);
  if (!install.ok) return { ok: false, error: `pip install failed: ${install.error}` };
  return checkPythonPackages(bin, packages);
}

// Runner skills (manifest.dynamicPackages) take the packages a method script
// needs in the payload. Only plain package names are accepted — no URLs,
// paths, version pins or installer flags reach pip/CRAN.
const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

function withPayloadPackages(manifest, payload) {
  if (!manifest.dynamicPackages) return { manifest };
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
  const install = list(payload?.packages);
  const imports = list(payload?.imports);
  const bad = [...install, ...imports].filter((p) => !PACKAGE_NAME.test(p));
  if (bad.length) return { error: `Invalid package name(s): ${bad.join(', ')}` };
  if (!install.length) return { manifest };
  return {
    manifest: {
      ...manifest,
      requiredRuntimePackages: [...(manifest.requiredRuntimePackages || []), ...(imports.length ? imports : install)],
      installPackages: [...(manifest.installPackages || manifest.requiredRuntimePackages || []), ...install],
    },
  };
}

/**
 * Runtime + package pre-flight in one call, shared by both executors.
 * Returns { ok, bin, version } or { ok: false, error, hint }.
 */
export async function prepareSkill(baseManifest, payload) {
  const merged = withPayloadPackages(baseManifest, payload);
  if (merged.error) return { ok: false, error: merged.error };
  const manifest = merged.manifest;
  const runtime = manifest.runtime || 'python';
  const rt = await checkRuntime(runtime);
  if (!rt.ok) return { ok: false, error: `Runtime unavailable: ${rt.error}`, hint: rt.hint };
  const pkgs = await ensureSkillPackages(manifest, rt.bin);
  if (!pkgs.ok) return { ok: false, error: pkgs.error };
  return { ok: true, bin: rt.bin, version: rt.version || null };
}

// ── Env building ──────────────────────────────────────────────────────────────
/**
 * Every real skill reads its inputs one of two ways: SKILL_PARAM_<KEY> env
 * vars (the convention nearly every skill actually uses), or a raw JSON
 * payload via argv/stdin (payloadMode:'argv'/'stdin', a couple of fetch
 * skills). This sets SKILL_PARAM_<KEY> for every top-level payload key
 * unconditionally — harmless for skills that don't read it, required for
 * the ones that do — plus SKILL_PAYLOAD/SKILL_PROJECT for back-compat.
 */
export function buildSkillEnv(payload, projectPath, runtime) {
  const env = runtime === 'r' ? rEnv() : { ...process.env };
  env.HYDROCLAW_SHARED = SHARED_DIR;
  for (const [k, v] of Object.entries(payload || {})) {
    env[`SKILL_PARAM_${k.toUpperCase()}`] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  env.SKILL_PAYLOAD = JSON.stringify(payload || {});
  if (projectPath) {
    env.SKILL_PROJECT = projectPath;
    env.SKILL_PROJECT_PATH = projectPath; // hydro-swarm.js's historical name for the same thing
  }
  return env;
}
