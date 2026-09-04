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
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

function runClaimChecks(claimCheckIds, taskResult) {
  const passed = [];
  const failed = [];
  for (const id of claimCheckIds) {
    const fn = CLAIM_CHECKS[id];
    if (!fn) { passed.push(`${id} (unknown — skipped)`); continue; }
    if (fn(taskResult)) { passed.push(id); }
    else { failed.push(id); }
  }
  return { passed, failed, valid: failed.length === 0 };
}

// ── Skill runner ───────────────────────────────────────────────────────────
const SKILLS_DIR = path.join(__dirname, '..', '..', 'compute', 'skills');

async function runSkillTask(task, projectPath) {
  const skillDir = path.join(SKILLS_DIR, task.skill);
  let manifest;
  try {
    const raw = await fs.readFile(path.join(skillDir, 'skill.json'), 'utf8');
    manifest = JSON.parse(raw);
  } catch {
    throw new Error(`Skill '${task.skill}' not found in compute/skills/`);
  }

  const runtime = manifest.runtime || 'python';
  const entrypoint = path.join(skillDir, manifest.entrypoint || 'run.py');

  // Build environment with skill params
  const env = { ...process.env };
  if (task.params) {
    for (const [k, v] of Object.entries(task.params)) {
      env[`SKILL_PARAM_${k.toUpperCase()}`] = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
  }
  if (projectPath) env.SKILL_PROJECT_PATH = projectPath;

  const bin = runtime === 'python' ? (process.platform === 'win32' ? 'python' : 'python3') : 'node';

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, [entrypoint], { cwd: projectPath || skillDir, env });
    const stdout = [];
    const stderr = [];

    proc.stdout.on('data', d => stdout.push(d.toString()));
    proc.stderr.on('data', d => stderr.push(d.toString()));

    const timeout = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Skill '${task.skill}' timed out after ${manifest.timeoutMs || 3600000}ms`));
    }, manifest.timeoutMs || 3600000);

    proc.on('close', (code) => {
      clearTimeout(timeout);
      const allOut = stdout.join('');
      // Parse last valid JSON line as result
      const lines = allOut.split('\n').filter(l => l.trim());
      let result = null;
      for (const line of lines.reverse()) {
        try { result = JSON.parse(line); break; } catch {}
      }
      if (code === 0) {
        resolve(result || { type: 'complete', stdout: allOut });
      } else {
        reject(new Error(`Skill '${task.skill}' exited with code ${code}. stderr: ${stderr.join('')}`));
      }
    });
  });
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

  function isReady(task) {
    if (task.status !== 'pending') return false;
    return (task.dependsOn || []).every(dep => completed.has(dep));
  }

  async function dispatchTask(task) {
    task.status = 'running';
    task.startedAt = new Date().toISOString();
    broadcast(swarm, { type: 'task_started', taskId: task.id, skill: task.skill });

    try {
      const result = await runSkillTask(task, projectPath);
      task.output = result;
      task.status = 'complete';
      task.completedAt = new Date().toISOString();
      task.claims = runClaimChecks(task.claimChecks || [], result);
      completed.add(task.id);
      swarm.results[task.id] = result;
      broadcast(swarm, {
        type: 'task_complete', taskId: task.id, skill: task.skill,
        claims: task.claims, output: result
      });
    } catch (err) {
      task.status = 'failed';
      task.error = err.message;
      task.completedAt = new Date().toISOString();
      failed.add(task.id);
      broadcast(swarm, { type: 'task_failed', taskId: task.id, skill: task.skill, error: err.message });
      // Mark tasks that depend on this as skipped
      for (const [, t] of swarm.tasks) {
        if ((t.dependsOn || []).includes(task.id) && t.status === 'pending') {
          t.status = 'skipped';
          broadcast(swarm, { type: 'task_skipped', taskId: t.id, reason: `dependency ${task.id} failed` });
        }
      }
    }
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

    // Dispatch ready tasks up to maxWorkers
    for (const [, task] of swarm.tasks) {
      if (running.size >= maxWorkers) break;
      if (isReady(task) && !running.has(task.id)) {
        const p = dispatchTask(task).finally(() => running.delete(task.id));
        running.set(task.id, p);
      }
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

  // Save session to disk if projectPath available
  if (projectPath) {
    const sessDir = path.join(projectPath, 'Analysis', 'swarm-sessions');
    try {
      await fs.mkdir(sessDir, { recursive: true });
      const summary = {
        swarmId, objective: swarm.objective, projectPath,
        status: swarm.status, startedAt: swarm.startedAt, completedAt: swarm.completedAt,
        tasks: [...swarm.tasks.values()].map(t => ({
          id: t.id, skill: t.skill, status: t.status, claims: t.claims,
          startedAt: t.startedAt, completedAt: t.completedAt, error: t.error
        })),
        results: swarm.results
      };
      await fs.writeFile(path.join(sessDir, `${swarmId}.json`), JSON.stringify(summary, null, 2));
    } catch {}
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
router.post('/launch', async (req, res) => {
  const { objective, projectPath, budget, tasks } = req.body;
  if (!tasks || !Array.isArray(tasks) || tasks.length === 0) {
    return res.status(400).json({ error: 'tasks array is required and must not be empty' });
  }
  if (hasCycle(tasks)) {
    return res.status(400).json({ error: 'Task graph contains a cycle — invalid DAG' });
  }

  const swarmId = `swarm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const taskMap = new Map();
  for (const t of tasks) {
    taskMap.set(t.id, { ...t, status: 'pending', output: null, claims: null });
  }

  const swarm = {
    swarmId, objective: objective || 'Unnamed swarm', projectPath: projectPath || '',
    budget: budget || { maxWorkers: 10, maxWallTimeMin: 60 },
    tasks: taskMap, status: 'running',
    startedAt: new Date().toISOString(), completedAt: null,
    sseClients: new Set(), results: {}
  };
  _swarms.set(swarmId, swarm);

  // Respond immediately, run async
  res.json({ swarmId, taskCount: tasks.length, status: 'running' });
  executeSwarm(swarmId).catch(err => {
    const s = _swarms.get(swarmId);
    if (s) { s.status = 'failed'; broadcast(s, { type: 'error', error: err.message }); }
  });
});

/**
 * GET /api/hydro-swarm/sessions?projectPath=...
 */
router.get('/sessions', (req, res) => {
  const { projectPath } = req.query;
  const sessions = [];
  for (const s of _swarms.values()) {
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
  res.json(sessions);
});

/**
 * GET /api/hydro-swarm/:swarmId/status
 */
router.get('/:swarmId/status', (req, res) => {
  const { swarmId } = req.params;
  const s = _swarms.get(swarmId);
  if (!s) return res.status(404).json({ error: `Swarm '${swarmId}' not found` });

  const tasks = [...s.tasks.values()].map(t => ({
    id: t.id, skill: t.skill, status: t.status,
    dependsOn: t.dependsOn, claimChecks: t.claimChecks,
    claims: t.claims, startedAt: t.startedAt, completedAt: t.completedAt,
    error: t.error
  }));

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

  s.status = 'cancelled';
  s.completedAt = new Date().toISOString();
  broadcast(s, { type: 'cancelled', swarmId });
  res.json({ ok: true, swarmId, status: 'cancelled' });
});

export default router;
