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
import {
  SKILLS_DIR, loadSkillManifest, listSkills,
  prepareSkill, buildSkillEnv, buildSpawnArgs, writeProvenance, persistClaimResult,
} from '../utils/skillRunner.js';
import { setStage } from '../utils/usage.js';
import { isDownloadStep, storeDownload, takeDownload, cacheKey } from '../utils/sharedDownloads.js';

const router = express.Router();

// ── Job registry ───────────────────────────────────────────────────────────────
// Map<jobId, { skillId, projectPath, proc, startedAt, payload }>
const _jobs = new Map();

function _jobId() {
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ── Memory gate ────────────────────────────────────────────────────────────────
function _freeMemoryMB() {
  return Math.floor(os.freemem() / 1024 / 1024);
}

// ── Payload validation (minimal — checks required fields from skill.json params) ─
function _validatePayload(manifest, payload) {
  const schema = manifest.params;
  if (!schema || !schema.required) return { ok: true };
  const missing = schema.required.filter(k => payload[k] == null);
  if (missing.length) return { ok: false, error: `Missing required params: ${missing.join(', ')}` };
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/hydro-fetch/skills
 * List all registered compute skills with their manifests.
 */
router.get('/skills', async (req, res) => {
  const skills = await listSkills(req.query.projectPath || undefined);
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
  // A relative path would resolve against HydroClaw's own folder: runs write into a study only.
  if (projectPath !== undefined && projectPath !== null) {
    const isDir = typeof projectPath === 'string' && path.isAbsolute(projectPath)
      && (await fs.stat(projectPath).catch(() => null))?.isDirectory();
    if (!isDir) return res.status(400).json({ error: `projectPath must be the absolute path of an existing study folder, got "${projectPath}"` });
  }

  const manifest = await loadSkillManifest(skillId, projectPath);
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

  if (projectPath && skillId === 'hydro-assemble-manuscript') {
    await setStage(projectPath, 'manuscript');
    // A fresh readiness verdict (.hydroclaw/readiness.json) for the assembler to label the document by.
    const { readStudy } = await import('../utils/study.js');
    await readStudy(projectPath).catch((e) => console.error('[hydro-fetch] readiness before assembly:', e.message));
  }

  // ── 4–5. Runtime + package pre-flight (installs into private envs) ──────────
  const runtimeCheck = await prepareSkill(manifest, payload);
  if (!runtimeCheck.ok) {
    return res.status(503).json({ error: runtimeCheck.error, runtime: manifest.runtime, hint: runtimeCheck.hint });
  }

  // ── 6. Memory gate (soft warning, not a hard block) ────────────────────────
  const freeMemMB = _freeMemoryMB();
  const maxMemMB  = manifest.maxMemoryMB || 4096;
  const memWarn   = freeMemMB < maxMemMB
    ? `Low memory: ${freeMemMB} MB free, skill may need up to ${maxMemMB} MB.`
    : null;

  // ── 6b. The same download made earlier (by this or another study) is copied, not fetched again
  const downloadKey = projectPath && isDownloadStep({}, manifest) ? await cacheKey(manifest, payload, projectPath).catch(() => null) : null;
  const shared = downloadKey ? await takeDownload(downloadKey, projectPath, payload.output_dir) : null;
  if (shared) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders();
    _sseWrite(res, { type: 'job_started', jobId: null, skillId, runtime: manifest.runtime, reused: true });
    _sseWrite(res, { ...shared.result, reused_download: { retrieved_at: shared.retrievedAt } });
    _sseWrite(res, { type: 'provenance', file: shared.provenanceFile });
    _sseWrite(res, { type: 'job_complete', jobId: null, exitCode: 0 });
    return res.end();
  }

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
  const spawnBin = runtimeCheck.bin;
  const spawnArgs = buildSpawnArgs(manifest, payload);
  const spawnEnv = buildSkillEnv(payload, projectPath, manifest.runtime, manifest.id);

  // ── 9. Spawn ────────────────────────────────────────────────────────────────
  // cwd is the project, so relative params ('Data/raw/q.csv') and default
  // output dirs resolve inside it — not inside compute/skills/<id>/.
  const proc = spawn(spawnBin, spawnArgs, {
    stdio:  ['pipe', 'pipe', 'pipe'],
    env:    spawnEnv,
    shell:  false,                // never shell: true — prevents PATH injection
    cwd:    projectPath || manifest._dir,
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
  let finalResult = null;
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
          if (parsed && (parsed.type === 'complete' || parsed.type === 'error')) {
            finalResult = parsed;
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

    const provenanceFile = await writeProvenance({
      projectPath, manifest, payload, bin: spawnBin, runtimeVersion: runtimeCheck.version, startedAt,
      exitCode: code, result: finalResult, via: 'hydro-fetch',
    });
    if (provenanceFile) _sseWrite(res, { type: 'provenance', file: provenanceFile });

    if (code === 0 && finalResult?.type !== 'error') {
      if (downloadKey && finalResult) await storeDownload(downloadKey, projectPath, finalResult, provenanceFile);
      if (lastClaimResult && projectPath) {
        try {
          await persistClaimResult(projectPath, skillId, lastClaimResult, { provenance: provenanceFile });
        } catch (err) {
          console.error(`[hydro-fetch] Failed to persist claim result for '${skillId}':`, err.message);
        }
      }
      _sseWrite(res, { type: 'job_complete', jobId, exitCode: 0 });
    } else {
      _sseWrite(res, { type: 'job_error', jobId, exitCode: code, signal,
        message: finalResult?.type === 'error'
          ? finalResult.message
          : `Skill '${skillId}' exited with code ${code}${signal ? ` (signal: ${signal})` : ''}.` });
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
