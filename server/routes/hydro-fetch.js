/**
 * server/routes/hydro-fetch.js
 * ─────────────────────────────
 * Language-agnostic compute skill executor with SSE streaming.
 *
 * Design principles:
 *  - Skills declare their runtime (node|python|shell) in skill.json
 *  - This route doesn't care what language a skill uses
 *  - Every spawn is guarded: pre-flight → timeout → abort-on-demand → job registry
 *  - Stdout is streamed as SSE; each line forwarded as a 'data' event
 *  - A bad Python or bad JS script cannot spiral: timeouts + singleton guards prevent it
 *
 * Endpoints:
 *   GET  /api/hydro-fetch/skills          List available compute skills
 *   GET  /api/hydro-fetch/jobs            List running jobs
 *   POST /api/hydro-fetch/run             Run a skill (SSE streaming response)
 *   DELETE /api/hydro-fetch/jobs/:jobId   Abort a running job
 */

import express from 'express';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Paths ──────────────────────────────────────────────────────────────────────
const SKILLS_DIR = path.join(__dirname, '..', '..', 'compute', 'skills');

// ── Job registry ───────────────────────────────────────────────────────────────
// Map<jobId, { skillId, projectPath, proc, startedAt, payload }>
const _jobs = new Map();

function _jobId() {
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ── Runtime resolution ────────────────────────────────────────────────────────
const RUNTIME_BINS = {
  node:   process.execPath,        // same Node binary running this server
  python: process.platform === 'win32' ? 'python' : 'python3',
  shell:  process.platform === 'win32' ? 'cmd'    : 'sh',
};

async function _checkRuntime(runtime) {
  const bin = RUNTIME_BINS[runtime];
  if (!bin) return { ok: false, error: `Unknown runtime '${runtime}'` };

  // For node, we always have it. For python/shell, try --version.
  if (runtime === 'node') return { ok: true, bin };

  return new Promise((resolve) => {
    const flag = runtime === 'shell' ? (process.platform === 'win32' ? '/C echo ok' : '-c echo ok') : '--version';
    const args  = runtime === 'shell' ? flag.split(' ') : [flag];
    const proc  = spawn(bin, args, { stdio: 'pipe', shell: false });
    let out = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { out += d; });
    proc.on('close', code => {
      resolve(code === 0
        ? { ok: true, bin, version: out.trim().split('\n')[0] }
        : { ok: false, error: `Runtime '${runtime}' (${bin}) not found or failed: ${out.trim()}` });
    });
    proc.on('error', err => resolve({ ok: false, error: err.message }));
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Runtime check timed out' }); }, 5000);
  });
}

// ── Package pre-flight (python) ───────────────────────────────────────────────
async function _checkPythonPackages(bin, packages) {
  if (!packages || packages.length === 0) return { ok: true };

  const script = packages.map(p => `import ${p.replace('-', '_')}`).join('; ');
  return new Promise((resolve) => {
    const proc = spawn(bin, ['-c', script], { stdio: 'pipe', shell: false });
    let err = '';
    proc.stderr.on('data', d => { err += d; });
    proc.on('close', code => {
      if (code === 0) return resolve({ ok: true });
      const missing = packages.filter(p => err.includes(p) || err.includes(p.replace('-', '_')));
      resolve({
        ok: false,
        error: `Missing Python packages: ${(missing.length ? missing : packages).join(', ')}. Run: pip install ${packages.join(' ')}`,
      });
    });
    proc.on('error', err => resolve({ ok: false, error: err.message }));
    setTimeout(() => { proc.kill(); resolve({ ok: false, error: 'Package check timed out' }); }, 10000);
  });
}

// ── Memory gate ────────────────────────────────────────────────────────────────
function _freeMemoryMB() {
  return Math.floor(os.freemem() / 1024 / 1024);
}

// ── Skill discovery ────────────────────────────────────────────────────────────
async function _loadSkillManifest(skillId) {
  const skillDir     = path.join(SKILLS_DIR, skillId);
  const manifestPath = path.join(skillDir, 'skill.json');
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw);
    manifest._dir = skillDir;
    return manifest;
  } catch {
    return null;
  }
}

async function _listSkills() {
  try {
    const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true });
    const skills = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifest = await _loadSkillManifest(entry.name);
      if (manifest) skills.push({
        id:          manifest.id,
        description: manifest.description || '',
        runtime:     manifest.runtime,
        version:     manifest.version || '1.0',
        singleton:   !!manifest.singleton,
        timeoutMs:   manifest.timeoutMs || 3600000,
        params:      manifest.params || {},
        tags:        manifest.tags || [],
        domain:      manifest.domain || null,
        intent:      manifest.intent || null,
      });
    }
    return skills;
  } catch {
    return [];
  }
}

// ── Payload validation (minimal — checks required fields from skill.json params) ─
function _validatePayload(manifest, payload) {
  const schema = manifest.params;
  if (!schema || !schema.required) return { ok: true };
  const missing = schema.required.filter(k => payload[k] == null);
  if (missing.length) return { ok: false, error: `Missing required params: ${missing.join(', ')}` };
  return { ok: true };
}

// ── Persist a skill's claim_result so it survives past the live SSE stream ────
// A fixed location regardless of each skill's own `output_dir` payload setting,
// so the Evaluation tab has one place to scan across every skill/run.
async function _persistClaimResult(projectPath, skillId, claimResult) {
  const claimsDir = path.join(projectPath, 'Simulation', 'analysis', 'claims');
  await fs.mkdir(claimsDir, { recursive: true });
  const ranAt = new Date().toISOString();
  const fileName = `${skillId}_${ranAt.replace(/[:.]/g, '-')}.json`;
  const record = { skillId, ranAt, claimResult };
  await fs.writeFile(path.join(claimsDir, fileName), JSON.stringify(record, null, 2), 'utf8');
}

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/hydro-fetch/skills
 * List all registered compute skills with their manifests.
 */
router.get('/skills', async (req, res) => {
  const skills = await _listSkills();
  res.json({ skills });
});

/**
 * GET /api/hydro-fetch/jobs
 * List currently running jobs.
 */
router.get('/jobs', (req, res) => {
  const jobs = [];
  for (const [jobId, job] of _jobs) {
    jobs.push({
      jobId,
      skillId:     job.skillId,
      projectPath: job.projectPath,
      startedAt:   job.startedAt,
      pid:         job.proc?.pid || null,
    });
  }
  res.json({ jobs });
});

/**
 * DELETE /api/hydro-fetch/jobs/:jobId
 * Abort a running job. Sends SIGTERM, then SIGKILL after 5s.
 */
router.delete('/jobs/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = _jobs.get(jobId);
  if (!job) return res.status(404).json({ error: `Job '${jobId}' not found or already finished` });

  const proc = job.proc;
  proc.kill('SIGTERM');
  setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 5000);

  _jobs.delete(jobId);
  res.json({ status: 'aborting', jobId });
});

/**
 * POST /api/hydro-fetch/run
 * Body: { skillId, projectPath, payload }
 *
 * Responses:
 *   - 400 if skill not found or payload invalid
 *   - 409 if singleton skill already running for this projectPath
 *   - 503 if runtime not available or packages missing
 *   - 200 SSE stream: each event is a JSON line from the skill's stdout
 *     Final events: { type: "job_started", jobId } and { type: "complete" | "error" }
 */
router.post('/run', async (req, res) => {
  const { skillId, projectPath, payload = {} } = req.body;

  // ── 1. Load manifest ────────────────────────────────────────────────────────
  if (!skillId) return res.status(400).json({ error: 'skillId is required' });

  const manifest = await _loadSkillManifest(skillId);
  if (!manifest) {
    return res.status(400).json({
      error: `Compute skill '${skillId}' not found in ${SKILLS_DIR}`,
      hint:  'Add a skill directory with a skill.json manifest.',
    });
  }

  // ── 2. Singleton guard ──────────────────────────────────────────────────────
  if (manifest.singleton) {
    for (const [existingJobId, job] of _jobs) {
      if (job.skillId === skillId && job.projectPath === (projectPath || '')) {
        return res.status(409).json({
          error: `Skill '${skillId}' is already running for this project.`,
          jobId: existingJobId,
          hint:  `Send DELETE /api/hydro-fetch/jobs/${existingJobId} to abort it first.`,
        });
      }
    }
  }

  // ── 3. Payload validation ───────────────────────────────────────────────────
  const validation = _validatePayload(manifest, payload);
  if (!validation.ok) return res.status(400).json({ error: validation.error });

  // ── 4. Runtime pre-flight ───────────────────────────────────────────────────
  const runtimeCheck = await _checkRuntime(manifest.runtime);
  if (!runtimeCheck.ok) {
    return res.status(503).json({
      error:   `Runtime unavailable: ${runtimeCheck.error}`,
      runtime: manifest.runtime,
      hint:    manifest.runtime === 'python'
               ? 'Install Python 3 and ensure it is on PATH.'
               : `Install Node.js or make '${manifest.runtime}' available on PATH.`,
    });
  }

  // ── 5. Package pre-flight (Python only) ────────────────────────────────────
  if (manifest.runtime === 'python' && manifest.requiredRuntimePackages?.length) {
    const pkgCheck = await _checkPythonPackages(runtimeCheck.bin, manifest.requiredRuntimePackages);
    if (!pkgCheck.ok) {
      return res.status(503).json({ error: pkgCheck.error });
    }
  }

  // ── 6. Memory gate (soft warning, not a hard block) ────────────────────────
  const freeMemMB = _freeMemoryMB();
  const maxMemMB  = manifest.maxMemoryMB || 4096;
  const memWarn   = freeMemMB < maxMemMB
    ? `Low memory: ${freeMemMB} MB free, skill may need up to ${maxMemMB} MB.`
    : null;

  // ── 7. Resolve entrypoint ───────────────────────────────────────────────────
  const entrypoint = path.join(manifest._dir, manifest.entrypoint);
  try { await fs.access(entrypoint); }
  catch {
    return res.status(400).json({
      error: `Entrypoint '${manifest.entrypoint}' not found in skill directory.`,
      path:  entrypoint,
    });
  }

  // ── 8. Build spawn args ─────────────────────────────────────────────────────
  const payloadStr = JSON.stringify(payload);
  let   spawnBin, spawnArgs;

  if (manifest.runtime === 'node') {
    spawnBin  = runtimeCheck.bin;
    spawnArgs = [entrypoint];
    if (manifest.payloadMode !== 'stdin' && manifest.payloadMode !== 'env')
      spawnArgs.push(payloadStr);
  } else if (manifest.runtime === 'python') {
    spawnBin  = runtimeCheck.bin;
    spawnArgs = [entrypoint];
    if (manifest.payloadMode !== 'stdin' && manifest.payloadMode !== 'env')
      spawnArgs.push(payloadStr);
  } else if (manifest.runtime === 'shell') {
    spawnBin  = process.platform === 'win32' ? 'cmd' : 'sh';
    spawnArgs = process.platform === 'win32'
      ? ['/C', entrypoint, payloadStr]
      : [entrypoint, payloadStr];
  }

  const spawnEnv = {
    ...process.env,
    SKILL_PAYLOAD: payloadStr,    // available regardless of payloadMode
    SKILL_PROJECT: projectPath || '',
  };

  // ── 9. Spawn ────────────────────────────────────────────────────────────────
  const proc = spawn(spawnBin, spawnArgs, {
    stdio:  ['pipe', 'pipe', 'pipe'],
    env:    spawnEnv,
    shell:  false,                // never shell: true — prevents PATH injection
    cwd:    manifest._dir,
  });

  if (manifest.payloadMode === 'stdin') {
    proc.stdin.write(payloadStr + '\n');
    proc.stdin.end();
  }

  const jobId    = _jobId();
  const startedAt = new Date().toISOString();
  _jobs.set(jobId, { skillId, projectPath: projectPath || '', proc, startedAt, payload });

  // ── 10. Hard timeout ────────────────────────────────────────────────────────
  const timeoutMs = manifest.timeoutMs || 3600000;
  const timeoutHandle = setTimeout(() => {
    if (_jobs.has(jobId)) {
      proc.kill('SIGTERM');
      setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 5000);
      _jobs.delete(jobId);
      _sseWrite(res, { type: 'timeout', jobId, timeoutMs,
        message: `Skill '${skillId}' exceeded timeout of ${timeoutMs}ms and was terminated.` });
      res.end();
    }
  }, timeoutMs);

  // ── 11. SSE setup ───────────────────────────────────────────────────────────
  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.flushHeaders();

  // First event: job metadata
  _sseWrite(res, { type: 'job_started', jobId, skillId, runtime: manifest.runtime,
    pid: proc.pid, timeoutMs, memWarn });

  // ── 12. Stream stdout ───────────────────────────────────────────────────────
  // Several real compute skills (hydro-flood-frequency, hydro-baseflow-separation,
  // hydro-spi-computation, etc.) embed a `claim_result` object — pass/fail quality
  // checks like distribution_fit_pass, at_least_10_peaks — in their final output
  // line. Nothing has ever persisted it: it only ever existed in this SSE stream,
  // gone the moment the live run ended. Track the last one seen so it can be
  // written to disk once the process exits successfully (see step 13).
  let lastClaimResult = null;
  let stdoutBuf = '';
  proc.stdout.on('data', chunk => {
    stdoutBuf += chunk.toString();
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf  = stdoutBuf.slice(nl + 1);
      if (!line) continue;

      if (manifest.outputMode === 'json-lines') {
        try {
          const parsed = JSON.parse(line);
          if (parsed && typeof parsed === 'object' && parsed.claim_result) {
            lastClaimResult = parsed.claim_result;
          }
          _sseWrite(res, parsed);
        } catch {
          _sseWrite(res, { type: 'raw', line });
        }
      } else {
        _sseWrite(res, { type: 'raw', line });
      }
    }
  });

  // Stream stderr as 'stderr' events (not errors unless process exits non-zero)
  proc.stderr.on('data', chunk => {
    _sseWrite(res, { type: 'stderr', line: chunk.toString().trim() });
  });

  // ── 13. Process exit ────────────────────────────────────────────────────────
  proc.on('close', async (code, signal) => {
    clearTimeout(timeoutHandle);
    _jobs.delete(jobId);

    if (code === 0) {
      if (lastClaimResult && projectPath) {
        try {
          await _persistClaimResult(projectPath, skillId, lastClaimResult);
        } catch (err) {
          console.error(`[hydro-fetch] Failed to persist claim result for '${skillId}':`, err.message);
        }
      }
      _sseWrite(res, { type: 'job_complete', jobId, exitCode: 0 });
    } else {
      _sseWrite(res, { type: 'job_error', jobId, exitCode: code, signal,
        message: `Skill '${skillId}' exited with code ${code}${signal ? ` (signal: ${signal})` : ''}.` });
    }
    res.end();
  });

  proc.on('error', err => {
    clearTimeout(timeoutHandle);
    _jobs.delete(jobId);
    _sseWrite(res, { type: 'job_error', jobId, message: `Spawn error: ${err.message}` });
    res.end();
  });

  // Clean up if client disconnects
  req.on('close', () => {
    if (_jobs.has(jobId)) {
      clearTimeout(timeoutHandle);
      proc.kill('SIGTERM');
      _jobs.delete(jobId);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SSE helper
// ─────────────────────────────────────────────────────────────────────────────
function _sseWrite(res, data) {
  try {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  } catch { /* client disconnected */ }
}

export default router;
