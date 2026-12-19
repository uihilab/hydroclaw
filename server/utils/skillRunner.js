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
import os from 'os';
import { fileURLToPath } from 'url';
import { getPythonBin } from './pythonEnv.js';
import { guardPayload } from './scriptGuard.js';
import { containerEnv } from './containers.js';
import { venvPythonPath } from '../../scripts/setup-python-env.js';
import { findRscript, ensureRPackages, rEnv } from '../../scripts/setup-r-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..', '..');
export const SKILLS_DIR = path.join(REPO_ROOT, 'compute', 'skills');
const SHARED_DIR = path.join(SKILLS_DIR, '_shared');

// ── Skill discovery ──────────────────────────────────────────────────────────
// Skills come from three layers, searched in order:
//   core     compute/skills/                 (shipped, reviewed)
//   user     ~/.hydroclaw/skills/            (promoted from projects, shared across them)
//   project  <project>/.hydroclaw/skills/    (induced for this study)
// Ids are unique across layers and an earlier layer wins, so a project can
// add skills but never silently replace a core or user one.
export const USER_SKILLS_DIR = path.join(os.homedir(), '.hydroclaw', 'skills');
export const projectSkillsDir = (projectPath) => path.join(projectPath, '.hydroclaw', 'skills');

function skillRoots(projectPath) {
  const roots = [{ dir: SKILLS_DIR, scope: 'core' }, { dir: USER_SKILLS_DIR, scope: 'user' }];
  if (projectPath) roots.push({ dir: projectSkillsDir(projectPath), scope: 'project' });
  return roots;
}

async function readManifest(dir, scope) {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(dir, 'skill.json'), 'utf8'));
    manifest._dir = dir;
    manifest._scope = scope;
    // Apply skill.schema.json's documented defaults. Without this, skills that
    // omit outputMode fell to 'raw', so their result lines never reached the
    // caller as structured events (and every run looked like a success).
    manifest.outputMode ??= 'json-lines';
    manifest.payloadMode ??= 'argv';
    manifest.entrypoint ??= 'run.py';
    manifest.status ??= scope === 'core' ? 'core' : 'induced';
    return manifest;
  } catch {
    return null;
  }
}

export async function loadSkillManifest(skillId, projectPath) {
  if (!/^[A-Za-z0-9_.-]+$/.test(skillId || '')) return null;
  for (const { dir, scope } of skillRoots(projectPath)) {
    const m = await readManifest(path.join(dir, skillId), scope);
    if (m) return m;
  }
  return null;
}

async function exists(p) {
  return fs.access(p).then(() => true).catch(() => false);
}

function summarize(manifest) {
  return {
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
    capabilityParams: manifest.capabilityParams || null,
    method: manifest.method || null,
    references: manifest.references || [],
    io: manifest.io || null,
    validation: manifest.validation || null,
    supersededBy: manifest.supersededBy || null,
    estimatedSeconds: manifest.estimatedSeconds || null,
    tags: manifest.tags || [],
    domain: manifest.domain || null,
    intent: manifest.intent || null,
    scope: manifest._scope,
    status: manifest.status,
    source: manifest.source || null,
  };
}

// Only skills whose entrypoint actually exists are listed — a registered
// skill with a missing script would otherwise be offered to agents and fail
// on every call.
export async function listSkills(projectPath) {
  const seen = new Set();
  const skills = [];
  for (const { dir, scope } of skillRoots(projectPath)) {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('_') || seen.has(entry.name)) continue;
      const manifest = await readManifest(path.join(dir, entry.name), scope);
      if (!manifest || !(await exists(path.join(manifest._dir, manifest.entrypoint)))) continue;
      seen.add(entry.name);
      skills.push(summarize(manifest));
    }
  }
  return skills;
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

// Files above this size are fingerprinted (size, mtime, hash of the first MB)
// instead of hashed in full, so registered archives don't stall provenance.
const FULL_HASH_LIMIT = 200 * 1024 * 1024;

export async function fingerprintFile(p) {
  const stat = await fs.stat(p).catch(() => null);
  if (!stat?.isFile()) return null;
  if (stat.size <= FULL_HASH_LIMIT) return await sha256File(p);
  const fh = await fs.open(p, 'r');
  const buf = Buffer.alloc(1 << 20);
  await fh.read(buf, 0, buf.length, 0);
  await fh.close();
  return `size:${stat.size};mtime:${Math.round(stat.mtimeMs)};head-sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
}

async function hashReferencedFiles(projectPath, values) {
  const files = {};
  for (const v of values) {
    const p = resolveInProject(projectPath, v);
    if (!p) continue;
    const fp = await fingerprintFile(p);
    if (fp) files[v] = fp;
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

export async function writeProvenance({ projectPath, manifest, payload, bin, runtimeVersion, startedAt, exitCode, result, via, run = null }) {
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
      skillScope: manifest._scope || null,
      skillStatus: manifest.status || null,
      source: manifest.source || null,
      via,
      // {swarmId, step, questionId} when a plan's pipeline ran it.
      run,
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
  const got = dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  // Library scripts report their file as output_file; plans name it by the capability's output (file, path).
  if (got === undefined && (dotted === 'file' || dotted === 'path') && obj && typeof obj.output_file === 'string') return obj.output_file;
  return got;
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
    // unref: a finished check must not keep the Node process alive until the timer fires.
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Runtime check timed out' }); }, 5000).unref();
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
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Package check timed out' }); }, 180000).unref(); // cold imports can be slow (py3dep compiles numba code at import: 15-160 s)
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
export async function prepareSkill(baseManifest, payload, ctx = {}) {
  // Agent-written scripts pass the no-fabrication check before anything is installed or run.
  if (payload?.script_file && !payload?.script && ['hydro-run-python', 'hydro-run-r', 'hydro-run-node'].includes(baseManifest?.id)) {
    return { ok: false, error: 'Pass the script inline (script); script_file is not accepted, so every script is checked before it runs.' };
  }
  const refused = guardPayload(baseManifest?.id, payload || {}, ctx);
  if (refused) return { ok: false, error: refused };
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
export function buildSkillEnv(payload, projectPath, runtime, skillId = null) {
  const env = runtime === 'r' ? rEnv() : { ...process.env };
  env.HYDROCLAW_SHARED = SHARED_DIR;
  // UTF-8 everywhere: on Windows Python otherwise prints with the console code page (cp1252) and a script
  // that prints "≤" or reads a UTF-8 file without an encoding fails.
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  // Settings → Containers: HYDROCLAW_CONTAINER_ENGINE / HYDROCLAW_CONTAINER_GPU for run_container().
  Object.assign(env, containerEnv());
  // Saved figures record which step made them (compute/skills/_shared/figure_data.py).
  if (skillId) env.HYDROCLAW_SKILL_ID = skillId;
  // Machine-wide PROJ/GDAL data paths (often a PostGIS install's) break the pyproj/rasterio/terra
  // wheels, which carry their own data; skills use those.
  delete env.PROJ_LIB; delete env.PROJ_DATA; delete env.GDAL_DATA;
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

// ── One-shot run (validation, availability probes) ───────────────────────────
/**
 * Run a skill to completion outside the SSE/pipeline executors and return
 * its final result line. Writes a provenance record like any other run.
 * @returns {Promise<{ok: boolean, result: object|null, error?: string, stderrTail?: string, provenanceFile?: string|null}>}
 */
export async function runSkillOnce({ skillId, payload = {}, projectPath, via = 'run-once', timeoutMs }) {
  const manifest = await loadSkillManifest(skillId, projectPath);
  if (!manifest) return { ok: false, result: null, error: `No skill '${skillId}'` };
  const prep = await prepareSkill(manifest, payload);
  if (!prep.ok) return { ok: false, result: null, error: prep.error };
  const startedAt = new Date().toISOString();
  return new Promise((resolve) => {
    const proc = spawn(prep.bin, buildSpawnArgs(manifest, payload), {
      cwd: projectPath || manifest._dir, env: buildSkillEnv(payload, projectPath, manifest.runtime, manifest.id),
    });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs || manifest.timeoutMs || 3600000);
    proc.on('close', async (code) => {
      clearTimeout(timer);
      const result = out.trim().split(/\r?\n/).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((x) => x && (x.type === 'complete' || x.type === 'error')) || null;
      const provenanceFile = await writeProvenance({ projectPath, manifest, payload, bin: prep.bin, runtimeVersion: prep.version, startedAt, exitCode: code, result, via });
      const ok = code === 0 && result?.type === 'complete';
      resolve({ ok, result, provenanceFile, ...(ok ? {} : { error: result?.message || `exited with code ${code}`, stderrTail: err.slice(-1500) }) });
    });
    proc.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, result: null, error: e.message }); });
  });
}
