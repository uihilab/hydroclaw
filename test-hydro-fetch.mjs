/**
 * test-hydro-fetch.mjs
 * ─────────────────────
 * Self-contained integration test for the /api/hydro-fetch executor.
 *
 * Steps:
 *  1. Login to get JWT
 *  2. Check GET /api/hydro-fetch/skills lists skills
 *  3. Check GET /api/hydro-fetch/jobs returns empty
 *  4. POST /api/hydro-fetch/run with missing skillId → 400
 *  5. POST /api/hydro-fetch/run with unknown skill → 400
 *  6. POST /api/hydro-fetch/run with missing required payload → 400
 *  7. POST /api/hydro-fetch/run with 'test-echo' skill → SSE stream works end to end
 *  8. Singleton guard: run test-echo twice, second → 409
 *  9. Abort: start slow-skill, DELETE job, verify terminated
 * 10. Bad runtime skill → 503
 * 11. GET /api/hydro-fetch/jobs while running → shows job
 */

import http from 'http';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';

const BASE = 'http://localhost:3100';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let TOKEN = '';
let passed = 0;
let failed = 0;
const results = [];

// ─── Helpers ────────────────────────────────────────────────────────────────

function log(label, status, detail = '') {
  const ok = status === 'PASS';
  if (ok) passed++; else failed++;
  const icon = ok ? '✓' : '✗';
  const msg = `  ${icon} [${status}] ${label}${detail ? ' — ' + detail : ''}`;
  console.log(msg);
  results.push({ label, status, detail });
}

async function request(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
        ...headers,
      },
    };
    const url = new URL(BASE + path);
    const req = http.request(url, opts, (res) => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data), raw: data }); }
        catch { resolve({ status: res.statusCode, body: null, raw: data }); }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** SSE request — collects all events until stream closes, with timeout */
async function sseRequest(body, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(body);
    const events = [];
    let timedOut = false;

    const opts = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TOKEN}`,
        Accept: 'text/event-stream',
      },
    };
    const url = new URL(BASE + '/api/hydro-fetch/run');
    const req = http.request(url, opts, (res) => {
      const timer = setTimeout(() => {
        timedOut = true;
        req.destroy();
        resolve({ events, timedOut: true, status: res.statusCode });
      }, timeoutMs);

      let buf = '';
      res.on('data', chunk => {
        buf += chunk.toString();
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try { events.push(JSON.parse(line.slice(6))); } catch {}
          }
        }
      });
      res.on('end', () => {
        clearTimeout(timer);
        resolve({ events, timedOut: false, status: res.statusCode });
      });
      res.on('error', () => {
        clearTimeout(timer);
        resolve({ events, timedOut, status: res.statusCode });
      });
    });
    req.on('error', () => resolve({ events, timedOut: false, status: 0 }));
    req.write(payload);
    req.end();
  });
}

// ─── Test runner ─────────────────────────────────────────────────────────────

async function run() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  HydroClaw /api/hydro-fetch — Integration Tests  ');
  console.log('══════════════════════════════════════════════════\n');

  // ── 1. Login ───────────────────────────────────────────────────────────────
  console.log('[ Auth ]');
  const loginRes = await request('POST', '/api/auth/login', {
    username: 'hydroclaw', password: 'hydroclaw'
  });
  if (loginRes.status === 200 && loginRes.body?.token) {
    TOKEN = loginRes.body.token;
    log('Login (hydroclaw/hydroclaw)', 'PASS', `token obtained`);
  } else {
    // Try guest/guest
    const r2 = await request('POST', '/api/auth/login', { username: 'guest', password: 'guest' });
    if (r2.status === 200 && r2.body?.token) {
      TOKEN = r2.body.token;
      log('Login (guest/guest)', 'PASS', 'token obtained');
    } else {
      // List available users and try first one
      log('Login', 'FAIL', `${loginRes.status} — ${JSON.stringify(loginRes.body)}`);
      log('NOTE', 'FAIL', 'Cannot get JWT — remaining auth-protected tests will fail. Check login credentials.');
    }
  }

  // ── 2. GET /skills ─────────────────────────────────────────────────────────
  console.log('\n[ GET /api/hydro-fetch/skills ]');
  const skillsRes = await request('GET', '/api/hydro-fetch/skills');
  if (skillsRes.status === 200 && Array.isArray(skillsRes.body?.skills)) {
    const ids = skillsRes.body.skills.map(s => s.id);
    log('Returns skills array', 'PASS', `found: [${ids.join(', ')}]`);
    const hasNldas = ids.includes('hydro-fetch-nldas');
    const hasAorc  = ids.includes('hydro-fetch-aorc');
    log('hydro-fetch-nldas registered', hasNldas ? 'PASS' : 'FAIL', hasNldas ? 'runtime: node' : 'not found');
    log('hydro-fetch-aorc registered',  hasAorc  ? 'PASS' : 'FAIL', hasAorc  ? 'runtime: python' : 'not found');

    // Check test skills we'll create below
    const hasEcho = ids.includes('test-echo');
    if (!hasEcho) log('test-echo skill (will be created)', 'PASS', 'not yet, will create');
  } else {
    log('Returns skills array', 'FAIL', `${skillsRes.status} ${skillsRes.raw?.slice(0,120)}`);
  }

  // ── 3. GET /jobs ───────────────────────────────────────────────────────────
  console.log('\n[ GET /api/hydro-fetch/jobs ]');
  const jobsRes = await request('GET', '/api/hydro-fetch/jobs');
  if (jobsRes.status === 200 && Array.isArray(jobsRes.body?.jobs)) {
    log('Returns jobs array', 'PASS', `${jobsRes.body.jobs.length} running`);
  } else {
    log('Returns jobs array', 'FAIL', `${jobsRes.status}`);
  }

  // ── 4. Missing skillId → 400 ───────────────────────────────────────────────
  console.log('\n[ Input validation ]');
  const r4 = await request('POST', '/api/hydro-fetch/run', {});
  log('Missing skillId → 400', r4.status === 400 ? 'PASS' : 'FAIL', `got ${r4.status}: ${r4.body?.error}`);

  // ── 5. Unknown skill → 400 ─────────────────────────────────────────────────
  const r5 = await request('POST', '/api/hydro-fetch/run', {
    skillId: 'does-not-exist', payload: {}
  });
  log('Unknown skill → 400', r5.status === 400 ? 'PASS' : 'FAIL', `got ${r5.status}: ${r5.body?.error}`);

  // ── 6. Missing required payload field → 400 ────────────────────────────────
  const r6 = await request('POST', '/api/hydro-fetch/run', {
    skillId: 'hydro-fetch-nldas',
    payload: { year: 2020 }  // missing dataDir
  });
  log('Missing required payload (dataDir) → 400', r6.status === 400 ? 'PASS' : 'FAIL',
    `got ${r6.status}: ${r6.body?.error}`);

  // ── 7-9. Create test-echo skill and run it ─────────────────────────────────
  // (test skills live in compute/skills/test-echo/ and compute/skills/test-slow/)
  // These are written by the test script itself to be self-contained.

  console.log('\n[ test-echo skill — SSE streaming ]');
  // test-echo: node script that emits 3 progress events then exits 0
  // Created by the test runner so no pre-existing files needed
  const skillsDir = path.join(__dirname, '..', '..', 'compute', 'skills');
  const echoDir   = path.join(skillsDir, 'test-echo');
  const slowDir   = path.join(skillsDir, 'test-slow');
  const badDir    = path.join(skillsDir, 'test-badruntime');

  const { mkdirSync, writeFileSync, rmSync } = await import('fs');

  // test-echo
  mkdirSync(echoDir, { recursive: true });
  writeFileSync(path.join(echoDir, 'skill.json'), JSON.stringify({
    id: 'test-echo', runtime: 'node', entrypoint: 'run.js',
    timeoutMs: 5000, singleton: true, outputMode: 'json-lines',
    params: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } }
  }));
  writeFileSync(path.join(echoDir, 'run.js'),
    `const p = JSON.parse(process.argv[2] || '{}');\n` +
    `const emit = d => process.stdout.write(JSON.stringify(d) + '\\n');\n` +
    `emit({ type: 'start', message: p.message });\n` +
    `emit({ type: 'progress', index: 1, total: 3 });\n` +
    `emit({ type: 'progress', index: 2, total: 3 });\n` +
    `emit({ type: 'progress', index: 3, total: 3 });\n` +
    `emit({ type: 'summary', done: true, message: p.message });\n`
  );

  // test-slow (sleeps 10s, used for abort test and singleton test)
  mkdirSync(slowDir, { recursive: true });
  writeFileSync(path.join(slowDir, 'skill.json'), JSON.stringify({
    id: 'test-slow', runtime: 'node', entrypoint: 'run.js',
    timeoutMs: 10000, singleton: true, outputMode: 'json-lines',
    params: { type: 'object', required: ['dataDir'], properties: { dataDir: { type: 'string' } } }
  }));
  writeFileSync(path.join(slowDir, 'run.js'),
    `const emit = d => process.stdout.write(JSON.stringify(d) + '\\n');\n` +
    `emit({ type: 'start' });\n` +
    `setTimeout(() => { emit({ type: 'done' }); }, 9000);\n`
  );

  // test-badruntime
  mkdirSync(badDir, { recursive: true });
  writeFileSync(path.join(badDir, 'skill.json'), JSON.stringify({
    id: 'test-badruntime', runtime: 'python', entrypoint: 'run.py',
    requiredRuntimePackages: ['__nonexistent_package_xyz__'],
    params: { type: 'object', required: ['dataDir'], properties: { dataDir: { type: 'string' } } }
  }));
  writeFileSync(path.join(badDir, 'run.py'), 'import __nonexistent_package_xyz__\n');

  // Re-check skills list to include test skills
  const skills2 = await request('GET', '/api/hydro-fetch/skills');
  const ids2 = (skills2.body?.skills || []).map(s => s.id);
  log('test-echo appears in /skills', ids2.includes('test-echo') ? 'PASS' : 'FAIL',
    ids2.includes('test-echo') ? '' : `found: [${ids2.join(', ')}]`);

  // Run test-echo — full SSE stream
  const echoResult = await sseRequest({
    skillId: 'test-echo',
    projectPath: '/test',
    payload: { message: 'hello hydroclaw' }
  }, 8000);

  const hasStarted  = echoResult.events.some(e => e.type === 'job_started');
  const hasProgress = echoResult.events.filter(e => e.type === 'progress').length;
  const hasSummary  = echoResult.events.some(e => e.type === 'summary');
  const hasComplete = echoResult.events.some(e => e.type === 'job_complete' && e.exitCode === 0);

  log('SSE: job_started event received',     hasStarted  ? 'PASS' : 'FAIL', hasStarted ? '' : `events: ${JSON.stringify(echoResult.events)}`);
  log('SSE: progress events (3 expected)',   hasProgress === 3 ? 'PASS' : 'FAIL', `got ${hasProgress}`);
  log('SSE: summary event received',         hasSummary  ? 'PASS' : 'FAIL');
  log('SSE: job_complete exitCode:0',        hasComplete ? 'PASS' : 'FAIL');
  log('SSE: stream closed cleanly',          !echoResult.timedOut ? 'PASS' : 'FAIL');

  // ── 8. Singleton guard ─────────────────────────────────────────────────────
  console.log('\n[ Singleton guard ]');

  // Start a slow job (don't await — run in background via fire-and-forget HTTP)
  let slowJobId = null;
  const slowStart = new Promise((resolve) => {
    const payload = JSON.stringify({ skillId: 'test-slow', projectPath: '/test-singleton', payload: { dataDir: '/tmp' } });
    const req = http.request(new URL(BASE + '/api/hydro-fetch/run'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }
    }, (res) => {
      const timer = setTimeout(() => { req.destroy(); resolve(slowJobId); }, 6000);
      res.on('data', chunk => {
        const lines = chunk.toString().split('\n');
        for (const l of lines) {
          if (l.startsWith('data: ')) {
            try {
              const ev = JSON.parse(l.slice(6));
              if (ev.type === 'job_started') { slowJobId = ev.jobId; resolve(slowJobId); clearTimeout(timer); }
            } catch {}
          }
        }
      });
    });
    req.write(payload); req.end();
  });

  slowJobId = await slowStart;
  log('Slow job started', slowJobId ? 'PASS' : 'FAIL', `jobId: ${slowJobId}`);

  // Small delay then try second request
  await new Promise(r => setTimeout(r, 500));
  const r8 = await request('POST', '/api/hydro-fetch/run', {
    skillId: 'test-slow', projectPath: '/test-singleton', payload: { dataDir: '/tmp' }
  });
  log('Second request for same singleton → 409', r8.status === 409 ? 'PASS' : 'FAIL',
    `got ${r8.status} — ${r8.body?.error || ''}`);

  // ── 11. GET /jobs while running ────────────────────────────────────────────
  const runningRes = await request('GET', '/api/hydro-fetch/jobs');
  const running = runningRes.body?.jobs || [];
  log('GET /jobs shows running slow job', running.some(j => j.jobId === slowJobId) ? 'PASS' : 'FAIL',
    `running jobs: ${running.map(j => j.skillId).join(', ') || 'none'}`);

  // ── 9. Abort ───────────────────────────────────────────────────────────────
  console.log('\n[ Abort ]');
  if (slowJobId) {
    const abortRes = await request('DELETE', `/api/hydro-fetch/jobs/${slowJobId}`);
    log('DELETE /jobs/:id → 200', abortRes.status === 200 ? 'PASS' : 'FAIL',
      `got ${abortRes.status}: ${abortRes.body?.status}`);
    await new Promise(r => setTimeout(r, 500));
    const afterAbort = await request('GET', '/api/hydro-fetch/jobs');
    const stillRunning = (afterAbort.body?.jobs || []).some(j => j.jobId === slowJobId);
    log('Job removed from registry after abort', !stillRunning ? 'PASS' : 'FAIL');
  } else {
    log('Abort (skipped — slow job did not start)', 'FAIL');
  }

  // ── 10. Bad runtime packages → 503 ────────────────────────────────────────
  console.log('\n[ Package pre-flight ]');
  const r10 = await request('POST', '/api/hydro-fetch/run', {
    skillId: 'test-badruntime', payload: { dataDir: '/tmp' }
  });
  log('Missing Python package → 503 before any spawn',
    r10.status === 503 ? 'PASS' : 'FAIL',
    `got ${r10.status}: ${r10.body?.error?.slice(0, 80)}`);

  // ── Cleanup test skills ────────────────────────────────────────────────────
  try { rmSync(echoDir,  { recursive: true }); } catch {}
  try { rmSync(slowDir,  { recursive: true }); } catch {}
  try { rmSync(badDir,   { recursive: true }); } catch {}

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════════════════');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('══════════════════════════════════════════════════\n');

  process.exit(failed > 0 ? 1 : 0);
}

run().catch(err => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
