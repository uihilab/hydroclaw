/**
 * Benchmark operations the platform performs on the user's behalf: editing the
 * configuration, downloading each workflow's inputs and published references
 * (experiments/prepare_benchmark.py, run by the server in HydroClaw's Python
 * environment), and summarizing results into a table and figure.
 */
import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { getPythonBin } from '../utils/pythonEnv.js';
import { ensureRPackages, rEnv } from '../../scripts/setup-r-env.js';
import { readResults } from './runner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EXP_DIR = path.join(REPO_ROOT, 'experiments');
const CONFIG_FILE = path.join(EXP_DIR, 'config.json');
const EXAMPLE_FILE = path.join(EXP_DIR, 'config.example.json');

// ── Configuration ───────────────────────────────────────────────────────────
export async function getConfig() {
  const raw = await fs.readFile(CONFIG_FILE, 'utf8').catch(() => null)
    ?? await fs.readFile(EXAMPLE_FILE, 'utf8');
  return { saved: await fs.access(CONFIG_FILE).then(() => true, () => false), config: JSON.parse(raw) };
}

export async function saveConfig(config) {
  const clean = {
    workRoot: String(config.workRoot || '~/HydroClaw/experiments'),
    claudeModel: String(config.claudeModel || 'sonnet'),
    endpointId: config.endpointId ? String(config.endpointId) : '',
    maxTurns: Math.max(1, Number(config.maxTurns) || 60),
    timeoutMin: Math.max(1, Number(config.timeoutMin) || 45),
    promoteThreshold: Math.min(1, Math.max(0, Number(config.promoteThreshold) || 0.95)),
    inputs: Object.fromEntries(Object.entries(config.inputs || {}).filter(([k, v]) => /^[A-Za-z0-9_]+$/.test(k) && v).map(([k, v]) => [k, String(v)])),
  };
  await fs.writeFile(CONFIG_FILE, JSON.stringify(clean, null, 2) + '\n');
  return clean;
}

// ── Data download job ───────────────────────────────────────────────────────
const job = { running: false, workflows: [], log: [], startedAt: null, finishedAt: null, exitCode: null };

export function dataStatus() {
  return { ...job, log: job.log.slice(-200) };
}

const expandHome = (p) => (p && p.startsWith('~') ? path.join(process.env.USERPROFILE || process.env.HOME || '', p.slice(1)) : p);

const WORKFLOWS = ['camels', 'b17c', 'spi', 'et0'];
// R packages the coverage fixtures use as reference implementations or for their example data sets.
const COVERAGE_R = ['jsonlite', 'trend', 'modifiedmk', 'changepoint', 'SPEI', 'lmom', 'ismev', 'quantreg', 'EGRET'];

/**
 * Download inputs and references for the chosen workflows (camels, b17c, spi,
 * et0) and, with 'coverage', the method-coverage fixtures
 * (experiments/prepare_coverage.py).
 */
export async function startDataDownload({ workflows = [...WORKFLOWS, 'coverage'], camelsZip = null } = {}) {
  if (job.running) throw new Error('A download is already running');
  const { config } = await getConfig();
  const inputs = expandHome(config.inputs?.bench_inputs);
  const references = expandHome(config.inputs?.bench_references);
  const coverage = expandHome(config.inputs?.coverage);
  if (!inputs || !references) throw new Error('Set the benchmark inputs and references folders in Setup first');
  const valid = workflows.filter((w) => [...WORKFLOWS, 'coverage'].includes(w));
  if (!valid.length) throw new Error('Choose at least one workflow');
  if (valid.includes('coverage') && !coverage) throw new Error('Set the method-coverage fixtures folder in Setup first');
  Object.assign(job, { running: true, workflows: valid, log: [], startedAt: new Date().toISOString(), finishedAt: null, exitCode: null });
  const add = (buf) => { for (const line of String(buf).split(/\r?\n/)) if (line.trim()) job.log.push(line); };
  const finish = (code) => Object.assign(job, { running: false, finishedAt: new Date().toISOString(), exitCode: code });
  const py = await getPythonBin();
  const run = (args, env = process.env) => new Promise((resolve) => {
    const child = spawn(py, args, { cwd: REPO_ROOT, env: { ...env, PYTHONUNBUFFERED: '1' } });
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('close', resolve);
    child.on('error', (e) => { add(e.message); resolve(-1); });
  });
  (async () => {
    let code = 0;
    const wfs = valid.filter((w) => w !== 'coverage');
    if (wfs.length) {
      const args = [path.join(EXP_DIR, 'prepare_benchmark.py'), '--inputs', inputs, '--references', references, '--only', wfs.join(',')];
      if (camelsZip) args.push('--camels-zip', expandHome(String(camelsZip)));
      code = await run(args);
    }
    if (valid.includes('coverage')) {
      add(`coverage: preparing R packages (${COVERAGE_R.join(', ')})`);
      const r = await ensureRPackages(COVERAGE_R, { log: add });
      if (!r.ok) add(`coverage: ${r.error} — fixtures that need R will be skipped`);
      const args = [path.join(EXP_DIR, 'prepare_coverage.py'), '--coverage', coverage, '--references', references];
      if (r.ok) args.push('--rscript', r.rscript);
      code = (await run(args, rEnv())) || code;
    }
    finish(code);
  })().catch((e) => { add(e.message); finish(-1); });
  return dataStatus();
}

// ── Summary and figure ──────────────────────────────────────────────────────
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One row per task × arm × condition. */
export async function summarize() {
  const results = await readResults();
  const groups = new Map();
  for (const r of results) {
    const k = `${r.task}|${r.arm}|${r.condition}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.entries()].map(([k, rs]) => {
    const [task, arm, condition] = k.split('|');
    return {
      task, arm, condition, difficulty: rs[0].difficulty ?? null, n: rs.length,
      fraction: mean(rs.map((r) => r.score?.fraction ?? 0)),
      reproduced: rs.filter((r) => (r.score?.fraction ?? 0) >= 0.95).length,
      tokens: mean(rs.map((r) => r.tokens?.weighted ?? 0)),
      costUsd: mean(rs.filter((r) => r.costUsd != null).map((r) => r.costUsd)),
      wallSec: mean(rs.map((r) => r.wallSec ?? 0)),
      turns: mean(rs.map((r) => r.turns ?? 0)),
      toolCalls: mean(rs.map((r) => r.toolCallsTotal ?? 0)),
      runRecords: mean(rs.map((r) => r.runRecords ?? 0)),
      failures: rs.filter((r) => r.error || r.timedOut).length,
      models: [...new Set(rs.flatMap((r) => r.modelsUsed || []))],
    };
  }).sort((a, b) => (a.difficulty ?? 0) - (b.difficulty ?? 0) || a.task.localeCompare(b.task) || a.arm.localeCompare(b.arm) || a.condition.localeCompare(b.condition));
}

/** Write summary.csv and comparison.png/.pdf (copied to manuscript/figures). */
export async function makeFigure() {
  const rows = await summarize();
  if (!rows.length) throw new Error('No results yet');
  const { config } = await getConfig();
  const outDir = path.join(expandHome(config.workRoot || '~/HydroClaw/experiments'), 'summary');
  await fs.mkdir(outDir, { recursive: true });
  const cols = ['task', 'difficulty', 'arm', 'condition', 'n', 'fraction', 'reproduced', 'tokens', 'costUsd', 'wallSec', 'turns', 'toolCalls', 'runRecords', 'failures'];
  await fs.writeFile(path.join(outDir, 'summary.csv'), [cols.join(','), ...rows.map((r) => cols.map((c) => r[c] ?? '').join(','))].join('\n') + '\n');
  const py = await getPythonBin();
  const result = await new Promise((resolve) => {
    const child = spawn(py, [path.join(EXP_DIR, 'plot_summary.py'), path.join(outDir, 'summary.csv'), outDir]);
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, err }));
    child.on('error', (e) => resolve({ code: -1, err: e.message }));
  });
  if (result.code !== 0) throw new Error(`Figure failed: ${result.err.slice(-400)}`);
  const figDir = path.join(REPO_ROOT, 'manuscript', 'figures');
  await fs.mkdir(figDir, { recursive: true });
  for (const ext of ['png', 'pdf']) await fs.copyFile(path.join(outDir, `comparison.${ext}`), path.join(figDir, `comparison.${ext}`));
  return { png: path.join(outDir, 'comparison.png'), dir: outDir };
}

export async function figurePath() {
  const { config } = await getConfig();
  return path.join(expandHome(config.workRoot || '~/HydroClaw/experiments'), 'summary', 'comparison.png');
}
