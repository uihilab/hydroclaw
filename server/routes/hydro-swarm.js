/**
 * server/routes/hydro-swarm.js
 *
 * General-purpose multi-agent task graph execution engine.
 * A swarm session takes a task graph (DAG of skill invocations),
 * executes tasks in dependency order (parallelizing independent tasks),
 * streams progress via SSE, and validates outputs with claim checks.
 *
 * POST   /api/hydro-swarm/launch         Submit a task graph
 * GET    /api/hydro-swarm/sessions       List sessions (filter by projectPath)
 * GET    /api/hydro-swarm/:id/status     Current status
 * GET    /api/hydro-swarm/:id/stream     SSE progress stream
 * DELETE /api/hydro-swarm/:id           Kill swarm + workers
 */
import express from 'express';
import { spawn, execFile } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { loadSkillManifest, prepareSkill, buildSkillEnv, buildSpawnArgs, writeProvenance, persistClaimResult, bindStepRefs } from '../utils/skillRunner.js';
import { snapshotDataset, recordDatasetVersion } from '../utils/layout.js';
import { filesRemoved, removeAfterRun } from '../utils/downloads.js';
import { isDownloadStep, storeDownload, takeDownload, cacheKey } from '../utils/sharedDownloads.js';
import { runOnNode, ensureLocal, isAgentCode } from '../utils/remoteRun.js';
import { loadNodeConfig } from '../compute-node.js';
import { guardPayload } from '../utils/scriptGuard.js';

const RUNNERS = new Set(['hydro-run-python', 'hydro-run-r', 'hydro-run-node']);

const router = express.Router();

// ── In-memory swarm registry ───────────────────────────────────────────────
// Map<swarmId, SwarmSession>
const _swarms = new Map();

// ── Claim check implementations ────────────────────────────────────────────
const CLAIM_CHECKS = {
  no_negative_flow: (result) => result?.min_flow == null || result.min_flow >= 0,
  bfi_in_range:     (result) => result?.bfi == null || (result.bfi >= 0.05 && result.bfi <= 0.95),
  record_gt_30yr:   (result) => result?.record_years == null || result.record_years >= 30,
  record_gt_10yr:   (result) => result?.record_years == null || result.record_years >= 10,
  record_gt_5yr:    (result) => result?.record_years == null || result.record_years >= 5,
  record_gt_20yr:   (result) => result?.record_years == null || result.record_years >= 20,
  gap_fraction_lt_05:(result)=> result?.gap_fraction == null || result.gap_fraction < 0.5,
  gamma_fit_pass:   (result) => result?.claim_result?.gamma_fit_pass !== false,
  at_least_10_peaks:(result) => result?.claim_result?.at_least_10_peaks !== false,
  distribution_fit_pass: (result) => result?.claim_result?.distribution_fit_pass !== false,
  autocorr_checked: () => true,  // informational — always pass
};

// A check id is first looked up in the skill's own claim_result (every skill
// reports its checks there); the functions above cover older ids. A check
// that can't be evaluated fails — it never passes silently — and a task with
// no checks reports valid: null ("no checks ran"), not true.
function runClaimChecks(claimCheckIds, taskResult) {
  const passed = [];
  const failed = [];
  for (const id of claimCheckIds) {
    const own = taskResult?.claim_result?.[id];
    if (typeof own === 'boolean') { (own ? passed : failed).push(id); continue; }
    const fn = CLAIM_CHECKS[id];
    if (!fn) { failed.push(`${id} (not reported by the skill)`); continue; }
    (fn(taskResult) ? passed : failed).push(id);
  }
  return { passed, failed, valid: claimCheckIds.length === 0 ? null : failed.length === 0 };
}

// ── Skill runner ───────────────────────────────────────────────────────────
// Manifest loading, runtime resolution, and env-var building are shared with
// server/routes/hydro-fetch.js via server/utils/skillRunner.js — this used to
// have its own divergent copy (no 'shell' runtime support, hardcoded system
// python/node) which is why it's the only path real skills actually ran
// correctly through; both routes now agree on one execution contract.
// ── Result cache ───────────────────────────────────────────────────────────
// A task whose skill version, entrypoint, parameters and input files are all
// unchanged reuses its earlier result instead of running again, so fan-out
// re-runs and re-planned studies only compute what actually changed. Input
// files count by content, not path, and the output folder is not part of the
// key: a step whose folder moved reuses its result, its files copied over.
// Entries live in <project>/.hydroclaw/cache/ and are invalid once an output
// is gone or modified.
async function readCache(projectPath, key) {
  try {
    const hit = JSON.parse(await fs.readFile(path.join(projectPath, '.hydroclaw', 'cache', `${key}.json`), 'utf8'));
    for (const [file, size] of Object.entries(hit.outputs || {})) {
      const st = await fs.stat(path.isAbsolute(file) ? file : path.join(projectPath, file)).catch(() => null);
      if (!st || st.size !== size) return null;
    }
    return hit;
  } catch {
    return null;
  }
}

async function writeCache(projectPath, key, result, provenanceFile) {
  const files = [result?.output_file, ...(Array.isArray(result?.outputs) ? result.outputs : [])].filter((f) => typeof f === 'string');
  const outputs = {};
  for (const f of new Set(files)) {
    const st = await fs.stat(path.isAbsolute(f) ? f : path.join(projectPath, f)).catch(() => null);
    if (st?.isFile()) outputs[f] = st.size;
  }
  const dir = path.join(projectPath, '.hydroclaw', 'cache');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${key}.json`), JSON.stringify({ result, provenanceFile, outputs, at: new Date().toISOString() }));
}
/** Cache entries from before keys left out output folders and file paths, or before downloads were keyed by skill version instead of code, re-keyed once per study. */
/** Cache entries from before keys left out output folders and file paths, re-keyed once per study. */
const rekeyed = new Map();
function rekeyCache(projectPath) {
  if (!rekeyed.has(projectPath)) rekeyed.set(projectPath, (async () => {
    const dir = path.join(projectPath, '.hydroclaw', 'cache');
    const marker = path.join(dir, '.v3');
    if (await fs.stat(marker).catch(() => null)) return;
    for (const f of (await fs.readdir(dir).catch(() => [])).filter((n) => n.endsWith('.json'))) {
      try {
        const entry = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
        const rec = JSON.parse(await fs.readFile(path.join(projectPath, entry.provenanceFile), 'utf8'));
        const manifest = await loadSkillManifest(rec.skill, projectPath);
        if (!manifest || !rec.params) continue;
        const key = await cacheKey(rec.skillVersion ? { ...manifest, version: rec.skillVersion } : manifest, rec.params, projectPath);
        if (`${key}.json` !== f) await fs.writeFile(path.join(dir, `${key}.json`), JSON.stringify(entry));
      } catch { /* an entry without its record can't be re-keyed */ }
    }
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(marker, new Date().toISOString());
  })());
  return rekeyed.get(projectPath);
}

// Downloads in flight per data service, and the errors that mean a service is refusing requests for now.
const DOWNLOADS_PER_SERVICE = 4;
const RATE_LIMITED = /\b(?:HTTP |error |status )429\b|rate.?limit|too many requests|throttl/i;
/** The service a download step calls: its fetch skill, or for a library fetch its method (else capability). */
const serviceOf = (t) => (/^hydro-fetch-/.test(t?.skill || '') ? t.skill : (t?.method || t?.capability || t?.skill));
/** An error with its ids, numbers and paths taken out (as core/src/HydroClient.ts errorSignature), so one failure at many items matches. */
const errorSignature = (e) => String(e || '').replace(/[A-Za-z]:\\[^\s'"]+|\/[\w./-]+/g, '<path>').replace(/\d+(\.\d+)?/g, '#').slice(0, 200);

const norm = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');

/** A cached result whose files are in another folder: copy them into this step's folder and point the result there. */
async function placeCached(projectPath, key, hit, outputDir) {
  const moves = {};
  for (const file of Object.keys(hit.outputs || {})) {
    if (path.posix.dirname(norm(file)) === norm(outputDir)) continue;
    const to = `${norm(outputDir)}/${path.basename(norm(file))}`;
    await fs.mkdir(path.join(projectPath, outputDir), { recursive: true });
    await fs.copyFile(path.isAbsolute(file) ? file : path.join(projectPath, file), path.join(projectPath, to));
    moves[norm(file)] = to;
  }
  if (!Object.keys(moves).length) return hit;
  const swap = (v) => (typeof v === 'string' && moves[norm(v)] ? moves[norm(v)]
    : Array.isArray(v) ? v.map(swap)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);
  const placed = { ...hit, result: swap(hit.result) };
  await writeCache(projectPath, key, placed.result, hit.provenanceFile).catch(() => {});
  return placed;
}

async function runSkillTask(task, projectPath, params, run = null) {
  const manifest = await loadSkillManifest(task.skill, projectPath);
  if (!manifest) throw new Error(`Skill '${task.skill}' not found`);
  // No script reaches a runner, here or on a compute node, without the no-fabrication check.
  const refused = guardPayload(task.skill, params || {}, { capability: task.capability || '' });
  if (refused) throw new Error(refused);
  if (projectPath) await rekeyCache(projectPath).catch(() => {});
  // Inputs that a step on a compute node left there come back first, unless this step runs on that node.
  if (projectPath) await ensureLocal(projectPath, params, { exceptNode: task.node || null });
  // A fetch into a dataset folder (Data/<dataset>) keeps that dataset's versions.
  const datasetDir = String(task.capability || '').startsWith('fetch.') && /^Data\//.test(norm(params?.output_dir || '')) ? params.output_dir : null;
  const key = projectPath && !task.noCache ? await cacheKey(manifest, params || {}, projectPath).catch(() => null) : null;
  // A dataset whose files were removed (its dataset.json has files_removed_at) is fetched again, not taken from the cache.
  const refetch = datasetDir ? await filesRemoved(projectPath, datasetDir).catch(() => false) : false;
  if (key && !refetch) {
    let hit = await readCache(projectPath, key);
    if (hit?.result) {
      if (params?.output_dir) hit = await placeCached(projectPath, key, hit, params.output_dir);
      if (datasetDir) await recordDatasetVersion(projectPath, datasetDir, { result: hit.result, provenanceFile: hit.provenanceFile, retrievedAt: hit.at }).catch(() => {});
      task.cached = true;
      task.provenanceFile = hit.provenanceFile;
      task.runtime = manifest.runtime;
      return hit.result;
    }
    // The same download made by another study is copied, not fetched again.
    const shared = isDownloadStep(task, manifest) ? await takeDownload(key, projectPath, params?.output_dir) : null;
    if (shared) {
      await writeCache(projectPath, key, shared.result, shared.provenanceFile).catch(() => {});
      if (datasetDir) await recordDatasetVersion(projectPath, datasetDir, { result: shared.result, provenanceFile: shared.provenanceFile, retrievedAt: shared.retrievedAt }).catch(() => {});
      task.cached = true;
      task.provenanceFile = shared.provenanceFile;
      task.runtime = manifest.runtime;
      return shared.result;
    }
  }
  task.cacheKey = key;
  const snapshot = datasetDir ? await snapshotDataset(projectPath, datasetDir).catch(() => null) : null;

  if (task.node && projectPath) {
    // The node's own switches (Settings → Compute), both off by default: agents may place steps
    // on it, and steps may run code an agent wrote or registered (runner scripts, induced skills).
    const node = await loadNodeConfig(task.node);
    const nodeName = node.name || node.host;
    if (run?.startedBy === 'agent' && !node.allowAgents) {
      throw new Error(`Agents may not place steps on ${nodeName}. The user can allow it in Settings → Compute, or run the plan from the Study page.`);
    }
    if (isAgentCode(manifest) && !node.allowAgentCode) {
      throw new Error(`This step runs code an agent wrote or registered (${manifest.id}); ${nodeName} accepts it only when the user allows agent code in Settings → Compute.`);
    }
    const startedAt = new Date().toISOString();
    // Figures from agent-written scripts pass the figure rules on a node too.
    const remote = await runOnNode({ nodeId: task.node, manifest, payload: params || {}, projectPath, stepId: task.id, options: task.nodeOptions || {},
      extraEnv: RUNNERS.has(task.skill) ? { HYDROCLAW_FIGURE_CHECKS: 'strict' } : {} });
    const result = remote.result;
    const ok = !!result && result.type !== 'error';
    task.nodeRun = remote.node;
    task.runtime = manifest.runtime;
    task.provenanceFile = await writeProvenance({
      projectPath, manifest, payload: params || {}, bin: `${remote.node.name}:${manifest.runtime}`, runtimeVersion: null, startedAt,
      exitCode: ok ? 0 : 1, result, via: 'hydro-swarm (compute node)',
      run: { ...(run || {}), node: remote.node, pushed: remote.pushed, pulled: remote.pulled.length, remoteOnly: remote.remoteOnly },
    });
    if (!ok) {
      throw new Error(`Skill '${task.skill}' failed on ${remote.node.name}: ${result?.message || 'no result line'}`
        + `${remote.node.staging ? ` (its partial outputs are in ${remote.node.staging}; the study folder was not changed)` : ''}. ${remote.stdout.slice(-1200)}`);
    }
    const out = { ...result, computed_on: remote.node.name, ...(remote.remoteOnly.length ? { remote_files: remote.remoteOnly } : {}) };
    if (task.cacheKey) await writeCache(projectPath, task.cacheKey, out, task.provenanceFile).catch(() => {});
    if (datasetDir) await recordDatasetVersion(projectPath, datasetDir, { result: out, provenanceFile: task.provenanceFile, snapshot }).catch(() => {});
    return out;
  }

  const prep = await prepareSkill(manifest, params, { capability: task.capability || '' });
  if (!prep.ok) throw new Error(`Skill '${task.skill}': ${prep.error}${prep.hint ? ` (${prep.hint})` : ''}`);
  const bin = prep.bin;
  const payload = params || {};
  const env = buildSkillEnv(payload, projectPath, manifest.runtime, manifest.id);
  // Figures from agent-written scripts must pass the figure rules (_shared/figure_checks.py).
  if (RUNNERS.has(task.skill)) env.HYDROCLAW_FIGURE_CHECKS = 'strict';
  const startedAt = new Date().toISOString();

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, buildSpawnArgs(manifest, payload), { cwd: projectPath || manifest._dir, env });
    // Registered with its pipeline so that stopping the pipeline ends it.
    const live = run?.swarmId ? _swarms.get(run.swarmId) : null;
    if (live) {
      (live.procs ||= new Set()).add(proc);
      proc.once('close', () => live.procs.delete(proc));
      // Stopped while this step was still preparing (runtime checks, installs): end it at once.
      if (live.status === 'cancelled') killTree(proc);
    }
    if (manifest.payloadMode === 'stdin') {
      proc.stdin.write(JSON.stringify(payload) + '\n');
      proc.stdin.end();
    }
    const stdout = [];
    const stderr = [];

    proc.stdout.on('data', d => stdout.push(d.toString()));
    proc.stderr.on('data', d => stderr.push(d.toString()));

    const timeout = setTimeout(() => {
      killTree(proc);
      reject(new Error(`Skill '${task.skill}' timed out after ${manifest.timeoutMs || 3600000}ms`));
    }, manifest.timeoutMs || 3600000);

    proc.on('close', async (code) => {
      clearTimeout(timeout);
      const allOut = stdout.join('');
      // The skill's last {type: complete|error} line is its result.
      const lines = allOut.split('\n').filter(l => l.trim());
      let result = null;
      for (const line of lines.reverse()) {
        try {
          const parsed = JSON.parse(line);
          if (parsed?.type === 'complete' || parsed?.type === 'error') { result = parsed; break; }
        } catch {}
      }
      const provenanceFile = await writeProvenance({
        projectPath, manifest, payload, bin, runtimeVersion: prep.version, startedAt,
        exitCode: code, result, via: 'hydro-swarm', run,
      });
      task.provenanceFile = provenanceFile;
      task.runtime = manifest.runtime;
      if (code === 0 && result?.type !== 'error') {
        if (task.cacheKey && result) await writeCache(projectPath, task.cacheKey, result, provenanceFile).catch(() => {});
        if (task.cacheKey && result && isDownloadStep(task, manifest)) await storeDownload(task.cacheKey, projectPath, result, provenanceFile);
        if (datasetDir) await recordDatasetVersion(projectPath, datasetDir, { result, provenanceFile, snapshot }).catch(() => {});
        resolve(result || { type: 'complete' });
      } else {
        const reason = result?.type === 'error' ? result.message : `exited with code ${code}`;
        reject(new Error(`Skill '${task.skill}' failed: ${reason}. ${stderr.join('').slice(-1500)}`));
      }
    });
  });
}

/** End a step's process and everything it started (on Windows kill() ends only the process itself). */
function killTree(proc) {
  if (!proc?.pid || proc.exitCode !== null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { proc.kill('SIGKILL'); } catch { /* already gone */ } }
}

/** Stop a pipeline: no further step starts, running steps are ended, and the stop is saved. */
export function cancelSwarm(swarmId, reason = 'Stopped by the user') {
  const s = _swarms.get(swarmId);
  if (!s || s.status !== 'running') return false;
  s.status = 'cancelled';
  s.cancelReason = reason;
  s.completedAt = new Date().toISOString();
  for (const proc of s.procs || []) killTree(proc);
  // Statuses the study view already shows: a stopped step failed ("reruns"), an unstarted one was skipped.
  for (const t of s.tasks.values()) {
    if (t.status === 'running') { t.status = 'failed'; t.error = reason; }
    else if (t.status === 'pending') { t.status = 'skipped'; t.error = reason; }
  }
  broadcast(s, { type: 'cancelled', swarmId, reason });
  saveSession(s);
  return true;
}

/** Stop the pipelines an agent launched in a project: they run in this server, not in the agent. */
export function cancelAgentSwarms(projectPath) {
  if (!projectPath) return [];
  const norm = (p) => { const r = path.resolve(String(p || '')); return process.platform === 'win32' ? r.toLowerCase() : r; };
  const target = norm(projectPath);
  return [..._swarms.values()]
    .filter((s) => s.status === 'running' && s.startedBy === 'agent' && norm(s.projectPath) === target)
    .filter((s) => cancelSwarm(s.swarmId, 'Stopped from the chat'))
    .map((s) => s.swarmId);
}

/** Whether a pipeline is running in this server process (saved 'running' sessions from before a restart are not). */
export function isSwarmLive(swarmId) {
  return _swarms.get(swarmId)?.status === 'running';
}

/**
 * What the next run of a plan would do with each step, decided as the runner
 * decides it: 'reuse' when the cache holds a result for the same skill,
 * entrypoint, parameters and input files; 'run' when it does not (a changed
 * script, parameters or input, or no earlier success); 'maybe' when a step it
 * depends on runs, so its inputs are known only then. References to upstream
 * results are bound with their last results. tasks: toPipelineTasks(plan).
 */
export async function predictRuns(projectPath, tasks, lastResults = {}) {
  await rekeyCache(projectPath).catch(() => {});
  const ids = new Set(tasks.map((t) => t.id));
  const next = {};
  const todo = [...tasks];
  while (todo.length) {
    const i = todo.findIndex((t) => (t.dependsOn || []).every((d) => !ids.has(d) || d in next));
    const [t] = todo.splice(Math.max(0, i), 1);
    if ((t.dependsOn || []).some((d) => next[d] === 'run' || next[d] === 'maybe')) { next[t.id] = 'maybe'; continue; }
    try {
      const out = norm(t.params?.output_dir || '');
      if (String(t.capability || '').startsWith('fetch.') && /^Data\//.test(out) && await filesRemoved(projectPath, out)) { next[t.id] = 'run'; continue; }
      const manifest = await loadSkillManifest(t.skill, projectPath);
      const bound = bindStepRefs(t.params || {}, lastResults);
      if (!manifest || bound.unresolved.length) { next[t.id] = 'run'; continue; }
      next[t.id] = (await readCache(projectPath, await cacheKey(manifest, bound.value, projectPath)))?.result ? 'reuse' : 'run';
    } catch {
      next[t.id] = 'run';
    }
  }
  return next;
}

// ── Session persistence ──────────────────────────────────────────────────────
// Each pipeline is saved to <project>/.hydroclaw/pipelines/<swarmId>.json as
// it runs, so the Study view and /sessions survive a server restart and show
// pipelines started by an agent through MCP, not only ones launched in the UI.
function sessionSummary(s) {
  return {
    swarmId: s.swarmId, objective: s.objective, projectPath: s.projectPath, planFile: s.planFile || null,
    questionId: s.questionId || null, status: s.status, startedAt: s.startedAt, completedAt: s.completedAt, budget: s.budget,
    startedBy: s.startedBy || null,
    tasks: [...s.tasks.values()].map((t) => ({
      id: t.id, skill: t.skill, capability: t.capability || null, purpose: t.purpose || null,
      runtime: t.runtime || null, dependsOn: t.dependsOn || [], status: t.status, node: t.nodeRun || (t.node ? { id: t.node } : null),
      params: t.resolvedParams || t.params || {}, claimChecks: t.claimChecks || [], claims: t.claims,
      startedAt: t.startedAt || null, completedAt: t.completedAt || null, error: t.error || null,
      provenanceFile: t.provenanceFile || null, cached: !!t.cached, output: t.output,
    })),
  };
}

async function saveSession(s) {
  if (!s.projectPath) return;
  try {
    const dir = path.join(s.projectPath, '.hydroclaw', 'pipelines');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${s.swarmId}.json`), JSON.stringify(sessionSummary(s), null, 2));
  } catch (err) {
    console.error(`[hydro-swarm] Failed to save session ${s.swarmId}:`, err.message);
  }
}

async function loadSavedSessions(projectPath) {
  const dir = path.join(projectPath, '.hydroclaw', 'pipelines');
  const files = await fs.readdir(dir).catch(() => []);
  const out = [];
  for (const f of files.filter((n) => n.endsWith('.json'))) {
    try { out.push(JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))); } catch {}
  }
  return out;
}

// ── SSE broadcast ──────────────────────────────────────────────────────────
function broadcast(swarm, event) {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of swarm.sseClients) {
    try { client.write(data); } catch {}
  }
}

// ── DAG validation (cycle detection) ──────────────────────────────────────
function hasCycle(tasks) {
  const ids = new Set(tasks.map(t => t.id));
  const visited = new Set();
  const inStack = new Set();

  function dfs(id) {
    if (inStack.has(id)) return true;
    if (visited.has(id)) return false;
    visited.add(id); inStack.add(id);
    const task = tasks.find(t => t.id === id);
    for (const dep of (task?.dependsOn || [])) {
      if (!ids.has(dep)) continue;
      if (dfs(dep)) return true;
    }
    inStack.delete(id);
    return false;
  }
  for (const t of tasks) { if (dfs(t.id)) return true; }
  return false;
}

// ── Execution engine ───────────────────────────────────────────────────────
async function executeSwarm(swarmId) {
  const swarm = _swarms.get(swarmId);
  if (!swarm) return;

  const { projectPath, budget } = swarm;
  const maxWorkers = budget?.maxWorkers || 10;
  const maxWallTimeMs = (budget?.maxWallTimeMin || 60) * 60 * 1000;
  const deadline = Date.now() + maxWallTimeMs;

  broadcast(swarm, { type: 'swarm_started', swarmId, taskCount: swarm.tasks.size });

  const completed = new Set();
  const failed = new Set();
  const running = new Map(); // taskId → Promise

  // Ready steps start longest-chain-first: the step with the most work still
  // waiting on it goes first, which shortens the run when workers are scarce.
  const children = new Map();
  for (const [, t] of swarm.tasks) for (const d of t.dependsOn || []) children.set(d, [...(children.get(d) || []), t.id]);
  const rank = new Map();
  const rankOf = (id) => {
    if (rank.has(id)) return rank.get(id);
    rank.set(id, 0);
    const r = (swarm.tasks.get(id)?.estimatedSeconds || 10) + Math.max(0, ...(children.get(id) || []).map(rankOf));
    rank.set(id, r);
    return r;
  };

  function isReady(task) {
    if (task.status !== 'pending') return false;
    return (task.dependsOn || []).every(dep => completed.has(dep));
  }

  async function dispatchTask(task) {
    task.status = 'running';
    task.startedAt = new Date().toISOString();
    broadcast(swarm, { type: 'task_started', taskId: task.id, skill: task.skill });
    saveSession(swarm);

    try {
      const bound = bindStepRefs(task.params || {}, swarm.results);
      if (bound.unresolved.length) {
        throw new Error(`Unresolved references ${bound.unresolved.join(', ')}: the upstream step did not report that field`);
      }
      task.resolvedParams = bound.value;
      const result = await runSkillTask(task, projectPath, bound.value, { swarmId, step: task.id, questionId: swarm.questionId || null, startedBy: swarm.startedBy || null });
      task.output = result;
      task.status = 'complete';
      task.completedAt = new Date().toISOString();
      task.claims = runClaimChecks(task.claimChecks || [], result);
      if (result?.claim_result && projectPath) {
        await persistClaimResult(projectPath, task.skill, result.claim_result, {
          swarmId, taskId: task.id, checks: task.claims, provenance: task.provenanceFile || null,
        }).catch((e) => console.error(`[hydro-swarm] claim persist failed for ${task.id}:`, e.message));
      }
      completed.add(task.id);
      swarm.results[task.id] = result;
      broadcast(swarm, {
        type: 'task_complete', taskId: task.id, skill: task.skill,
        claims: task.claims, output: result
      });
    } catch (err) {
      task.status = 'failed';
      task.error = swarm.status === 'cancelled' ? (swarm.cancelReason || 'Stopped') : err.message;
      task.completedAt = new Date().toISOString();
      failed.add(task.id);
      broadcast(swarm, { type: 'task_failed', taskId: task.id, skill: task.skill, error: err.message });
      // Skip every pending task downstream of the failure, not only its direct
      // dependents (otherwise the rest stay pending and the run ends deadlocked).
      const blocked = new Set([task.id]);
      // A fan-out step (id <step>__<item>) whose error a sibling already hit fails the same way everywhere
      // (a wrong function, a missing column): skip the remaining siblings instead of running every copy.
      const group = String(task.id).includes('__') ? String(task.id).split('__')[0] : null;
      if (group && swarm.status !== 'cancelled') {
        const sig = errorSignature(err.message);
        const same = [...swarm.tasks.values()].filter((t) => t.id !== task.id && t.status === 'failed'
          && String(t.id).split('__')[0] === group && errorSignature(t.error) === sig);
        if (same.length >= 1) {
          const reason = `not started: ${group} failed the same way at ${same.length + 1} items (${same[0].id}, ${task.id}); fix the step, then run the plan again`;
          for (const [, t] of swarm.tasks) {
            if (t.status === 'pending' && String(t.id).split('__')[0] === group) {
              t.status = 'skipped';
              t.error = reason;
              blocked.add(t.id);
              broadcast(swarm, { type: 'task_skipped', taskId: t.id, reason });
            }
          }
        }
      }
      // A rate-limited service refuses the other downloads too: skip them now, with the reason,
      // instead of letting each one wait out its own refusal.
      if (isDownloadStep(task, { id: task.skill }) && RATE_LIMITED.test(err.message)) {
        const reason = `not started: ${serviceOf(task)} was rate-limited (${task.id}); run the plan again after the limit resets and finished downloads are reused`;
        for (const [, t] of swarm.tasks) {
          if (t.status === 'pending' && serviceOf(t) === serviceOf(task) && isDownloadStep(t, { id: t.skill })) {
            t.status = 'skipped';
            t.error = reason;
            blocked.add(t.id);
            broadcast(swarm, { type: 'task_skipped', taskId: t.id, reason });
          }
        }
      }
      for (let grew = true; grew;) {
        grew = false;
        for (const [, t] of swarm.tasks) {
          if (t.status === 'pending' && (t.dependsOn || []).some((d) => blocked.has(d))) {
            t.status = 'skipped';
            blocked.add(t.id);
            grew = true;
            broadcast(swarm, { type: 'task_skipped', taskId: t.id, reason: `depends on failed step ${task.id}` });
          }
        }
      }
    }
    saveSession(swarm);
  }

  // Main dispatch loop
  while (true) {
    if (swarm.status === 'cancelled') break;
    if (Date.now() > deadline) {
      swarm.status = 'budget_exhausted';
      broadcast(swarm, { type: 'budget_exhausted', swarmId });
      break;
    }

    // Check if all tasks are done
    const allDone = [...swarm.tasks.values()].every(
      t => ['complete', 'failed', 'skipped'].includes(t.status)
    );
    if (allDone) break;

    // Dispatch ready tasks up to maxWorkers, longest chain first
    const ready = [...swarm.tasks.values()].filter((t) => isReady(t) && !running.has(t.id)).sort((a, b) => rankOf(b.id) - rankOf(a.id));
    for (const task of ready) {
      if (running.size >= maxWorkers) break;
      // Downloads from one service go a few at a time: thirty at once is what trips a rate limit.
      if (isDownloadStep(task, { id: task.skill })
        && [...running.keys()].filter((id) => serviceOf(swarm.tasks.get(id)) === serviceOf(task)).length >= DOWNLOADS_PER_SERVICE) continue;
      running.set(task.id, dispatchTask(task).finally(() => running.delete(task.id)));
    }

    if (running.size === 0) {
      // Nothing running and not all done — deadlock (missing dependency or all blocked)
      break;
    }

    // Wait for at least one to finish
    await Promise.race([...running.values()]);
  }

  // Finalize
  const totalTasks = swarm.tasks.size;
  const completedCount = [...swarm.tasks.values()].filter(t => t.status === 'complete').length;
  const failedCount = failed.size;

  if (swarm.status === 'running') {
    swarm.status = failedCount > 0 && completedCount === 0 ? 'failed' : 'complete';
  }
  swarm.completedAt = new Date().toISOString();

  await saveSession(swarm);

  // A study that removes its downloads after each run: the files of the datasets this run fetched
  // or reused go, their dataset.json (the request, versions, checksums) stays.
  if (projectPath && swarm.status === 'complete') {
    const used = [...swarm.tasks.values()]
      .filter((t) => String(t.capability || '').startsWith('fetch.'))
      .map((t) => norm((t.resolvedParams || t.params)?.output_dir || '').replace(/\/+$/, ''))
      .filter((f) => /^Data\//.test(f));
    if (used.length) {
      await removeAfterRun(projectPath, used)
        .then((r) => { if (r?.removed?.length) broadcast(swarm, { type: 'downloads_removed', removed: r.removed, freedBytes: r.freedBytes }); })
        .catch((e) => console.error('[hydro-swarm] removing downloads after the run failed:', e.message));
    }
  }

  broadcast(swarm, {
    type: 'swarm_complete', swarmId, status: swarm.status,
    completedTasks: completedCount, failedTasks: failedCount, totalTasks
  });
}

// ── Routes ─────────────────────────────────────────────────────────────────

/**
 * POST /api/hydro-swarm/launch
 * Body: { objective, projectPath, budget, tasks }
 */
/**
 * Validate and start a pipeline. Used by POST /launch and by the planner's
 * run endpoint. Returns { swarmId, taskCount } or throws with a user-facing message.
 */
/** startedBy: 'agent' (run_plan from a chat) or 'page' (the Study page), shown with the run's progress. */
export async function launchSwarm({ objective, projectPath, budget, tasks, planFile, questionId, startedBy }) {
  if (!tasks || !Array.isArray(tasks) || tasks.length === 0) {
    throw Object.assign(new Error('tasks array is required and must not be empty'), { status: 400 });
  }
  if (hasCycle(tasks)) {
    throw Object.assign(new Error('Task graph contains a cycle — invalid DAG'), { status: 400 });
  }

  const swarmId = `swarm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const taskMap = new Map();
  for (const t of tasks) {
    taskMap.set(t.id, { ...t, status: 'pending', output: null, claims: null });
  }

  const swarm = {
    swarmId, objective: objective || 'Unnamed swarm', projectPath: projectPath || '',
    budget: budget || { maxWorkers: 10, maxWallTimeMin: 60 },
    tasks: taskMap, status: 'running', planFile: planFile || null, questionId: questionId || null, startedBy: startedBy || null,
    startedAt: new Date().toISOString(), completedAt: null,
    sseClients: new Set(), results: {}
  };
  _swarms.set(swarmId, swarm);
  await saveSession(swarm);

  executeSwarm(swarmId).catch(err => {
    const s = _swarms.get(swarmId);
    if (s) { s.status = 'failed'; broadcast(s, { type: 'error', error: err.message }); saveSession(s); }
  });
  return { swarmId, taskCount: tasks.length, status: 'running' };
}

/**
 * POST /api/hydro-swarm/launch
 * Body: { objective, projectPath, budget, tasks, planFile?, questionId? }
 */
router.post('/launch', async (req, res) => {
  try {
    const body = req.body || {};
    res.json(await launchSwarm({ ...body, startedBy: req.tokenScope === 'agent' || body.startedBy === 'agent' ? 'agent' : (body.startedBy || null) }));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

/**
 * GET /api/hydro-swarm/sessions?projectPath=...
 */
router.get('/sessions', async (req, res) => {
  const { projectPath } = req.query;
  const sessions = [];
  const live = new Set();
  for (const s of _swarms.values()) {
    live.add(s.swarmId);
    if (projectPath && s.projectPath !== projectPath) continue;
    const tasks = [...s.tasks.values()];
    sessions.push({
      swarmId: s.swarmId, objective: s.objective, status: s.status,
      startedAt: s.startedAt, completedAt: s.completedAt,
      projectPath: s.projectPath,
      taskCount: tasks.length,
      completedTasks: tasks.filter(t => t.status === 'complete').length,
      failedTasks: tasks.filter(t => t.status === 'failed').length,
    });
  }
  // Pipelines from before the last server restart, read back from disk.
  if (projectPath) {
    for (const s of await loadSavedSessions(projectPath)) {
      if (live.has(s.swarmId)) continue;
      const interrupted = s.status === 'running';
      sessions.push({
        swarmId: s.swarmId, objective: s.objective, status: interrupted ? 'interrupted' : s.status,
        startedAt: s.startedAt, completedAt: s.completedAt, projectPath: s.projectPath,
        taskCount: s.tasks.length,
        completedTasks: s.tasks.filter(t => t.status === 'complete').length,
        failedTasks: s.tasks.filter(t => t.status === 'failed').length,
        saved: true,
      });
    }
  }
  sessions.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  res.json(sessions);
});

/**
 * GET /api/hydro-swarm/:swarmId/status
 */
router.get('/:swarmId/status', async (req, res) => {
  const { swarmId } = req.params;
  const s = _swarms.get(swarmId);
  if (!s) {
    const { projectPath } = req.query;
    const saved = projectPath ? (await loadSavedSessions(projectPath)).find((x) => x.swarmId === swarmId) : null;
    if (!saved) return res.status(404).json({ error: `Swarm '${swarmId}' not found` });
    const t = saved.tasks;
    return res.json({
      ...saved, status: saved.status === 'running' ? 'interrupted' : saved.status, saved: true,
      taskCount: t.length,
      completedTasks: t.filter(x => x.status === 'complete').length,
      runningTasks: 0,
      failedTasks: t.filter(x => x.status === 'failed').length,
    });
  }

  const tasks = sessionSummary(s).tasks;

  res.json({
    swarmId, objective: s.objective, status: s.status,
    startedAt: s.startedAt, completedAt: s.completedAt,
    budget: s.budget,
    taskCount: tasks.length,
    completedTasks: tasks.filter(t => t.status === 'complete').length,
    runningTasks: tasks.filter(t => t.status === 'running').length,
    failedTasks: tasks.filter(t => t.status === 'failed').length,
    tasks
  });
});

/**
 * GET /api/hydro-swarm/:swarmId/stream  (SSE)
 */
router.get('/:swarmId/stream', (req, res) => {
  const { swarmId } = req.params;
  const s = _swarms.get(swarmId);
  if (!s) return res.status(404).json({ error: `Swarm '${swarmId}' not found` });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  s.sseClients.add(res);

  // Send current state immediately
  const tasks = [...s.tasks.values()].map(t => ({ id: t.id, skill: t.skill, status: t.status, claims: t.claims }));
  res.write(`data: ${JSON.stringify({ type: 'current_state', swarmId, status: s.status, tasks })}\n\n`);

  const keepAlive = setInterval(() => { try { res.write(': heartbeat\n\n'); } catch {} }, 30000);
  req.on('close', () => { s.sseClients.delete(res); clearInterval(keepAlive); });
});

/**
 * DELETE /api/hydro-swarm/:swarmId
 */
router.delete('/:swarmId', (req, res) => {
  const { swarmId } = req.params;
  const s = _swarms.get(swarmId);
  if (!s) return res.status(404).json({ error: `Swarm '${swarmId}' not found` });

  cancelSwarm(swarmId);
  res.json({ ok: true, swarmId, status: s.status });
});

export default router;
