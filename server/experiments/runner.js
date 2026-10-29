/**
 * Experiments: the same research task run through HydroClaw under different
 * conditions, scored against published values.
 *
 * Every run is a HydroClaw project (listed in the sidebar) and a HydroClaw
 * session started with the same functions the chat uses, so tokens are metered
 * and analyses recorded by HydroClaw itself.
 *
 * Arms
 *   claude-scaffold    Claude + HydroClaw tools and instructions; no shell or
 *                      file writing, so every number comes from a HydroClaw run.
 *   claude-control     Claude with the scaffold off (no HydroClaw tools,
 *                      instructions or skills); it writes and runs its own code.
 *   endpoint-scaffold  A saved custom endpoint (e.g. the lab's Qwen) through
 *                      HydroClaw's agent loop with HydroClaw tools.
 *   endpoint-control   The same endpoint with only file tools and run_python.
 *
 * Conditions
 *   cold  the user's skill library (~/.hydroclaw skills, recipes, sources,
 *         datasets) is set aside for the run, so capabilities must be induced.
 *   warm  the library holds what a passing cold run of the same arm learned.
 *
 * Configuration: experiments/config.json (see experiments/config.example.json).
 */
import fs from 'fs/promises';
import fsSync from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { queryClaudeSDK, abortClaudeSDKSession } from '../claude-sdk.js';
import { runAgent, abortAgentSession } from '../agent/loop.js';
import { listTools } from '../agent/tools.js';
import { addProjectManually } from '../projects.js';
import { writeProjectTemplates } from '../templates/index.js';
import { usageSummary } from '../utils/usage.js';
import { scoreRun } from './score.js';
import { loadGraph } from '../utils/graph.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EXP_DIR = path.join(REPO_ROOT, 'experiments');
const TASKS_DIR = path.join(EXP_DIR, 'tasks');
const CONFIG_FILE = path.join(EXP_DIR, 'config.json');
const HC_HOME = path.join(os.homedir(), '.hydroclaw');
const LIB_ITEMS = ['skills', 'recipes', 'sources', 'datasets.json'];
const STASH_MARKER = path.join(HC_HOME, '.experiment-stash.json');

export const ARMS = {
  'claude-scaffold': { kind: 'claude', scaffold: true },
  'claude-control': { kind: 'claude', scaffold: false },
  'endpoint-scaffold': { kind: 'endpoint', scaffold: true },
  'endpoint-control': { kind: 'endpoint', scaffold: false },
};
export const CONDITIONS = ['cold', 'warm'];

// Claude's built-in tools that write or execute: off in scaffold runs.
const CLAUDE_EXEC_TOOLS = ['Bash', 'BashOutput', 'KillShell', 'KillBash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
// Off in every run: web access (same information for all arms), questions to
// a user who isn't there, subagents and plan mode.
const CLAUDE_ALWAYS_OFF = ['WebFetch', 'WebSearch', 'AskUserQuestion', 'Task', 'ExitPlanMode'];

const expandHome = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const exists = (p) => fs.access(p).then(() => true).catch(() => false);
const slug = (s) => String(s).replace(/[^A-Za-z0-9_.-]+/g, '-');

// ── Configuration and tasks ─────────────────────────────────────────────────
export async function readConfig() {
  let cfg;
  try {
    cfg = JSON.parse(await fs.readFile(CONFIG_FILE, 'utf8'));
  } catch {
    throw new Error('Benchmark settings are not saved yet: open Benchmark → Setup and save them.');
  }
  cfg.workRoot = expandHome(cfg.workRoot || '~/HydroClaw/experiments');
  cfg.inputs = Object.fromEntries(Object.entries(cfg.inputs || {}).map(([k, v]) => [k, expandHome(String(v))]));
  return { maxTurns: 60, timeoutMin: 45, promoteThreshold: 0.95, claudeModel: 'sonnet', ...cfg };
}

/**
 * Fill a task string: {inputs.<key>} from the config's inputs (data folders,
 * reference files, repositories), {repo} with the results-free copy of the
 * task's repository, {sites} with the task's site list.
 */
function resolver(task, cfg, repoCopy) {
  return (text) => String(text).replace(/\{(inputs\.[A-Za-z0-9_]+|repo|sites)\}/g, (_, key) => {
    if (key === 'repo') {
      if (!repoCopy) throw new Error(`Task ${task.id} uses {repo} but declares no repo`);
      return repoCopy;
    }
    if (key === 'sites') return (task.sites || []).join(', ');
    const name = key.slice('inputs.'.length);
    if (!cfg.inputs[name]) throw new Error(`experiments/config.json: inputs.${name} is required by task ${task.id}`);
    return cfg.inputs[name];
  });
}

export async function loadTasks() {
  const out = [];
  const walk = async (dir) => {
    for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.name.endsWith('.json')) out.push(JSON.parse(await fs.readFile(full, 'utf8')));
    }
  };
  await walk(TASKS_DIR);
  out.push(...(await coverageTasks()));
  return out.sort((a, b) => (a.difficulty || 0) - (b.difficulty || 0) || a.id.localeCompare(b.id));
}

/**
 * Method-coverage tasks, one per prepared fixture: the graph names the method
 * (compute/graph), <inputs.coverage>/<method id>/ holds case.json
 * ({params, keys, columns, tolerance, source}) and the input file(s), and
 * <inputs.bench_references>/coverage/<method id>/expected.csv the reference
 * values (kept out of the folder the agent reads). The prompt names the method and its
 * capability, never a package, so the arm has to find or build it.
 */
async function coverageTasks() {
  let cfg;
  try { cfg = await readConfig(); } catch { return []; }
  const root = cfg.inputs.coverage;
  if (!root) return [];
  const graph = loadGraph({ refresh: true });
  const tasks = [];
  for (const id of await fs.readdir(root).catch(() => [])) {
    const m = graph.methods[id];
    let c;
    try { c = JSON.parse(await fs.readFile(path.join(root, id, 'case.json'), 'utf8')); } catch { continue; }
    if (!m) continue;
    const cap = graph.capabilities[m.capability];
    const inputs = (await fs.readdir(path.join(root, id))).filter((f) => f.startsWith('input'));
    if (!inputs.length) continue;
    tasks.push({
      id: `cov-${id}`, suite: 'coverage', workflow: `coverage/${m.domain}`, title: `${m.label} (${m.capability})`, difficulty: 1,
      method: id, domain: m.domain,
      prompt: `Apply the method "${m.label}" (capability ${m.capability}: ${cap?.label || ''}) to the input data in {inputs.coverage}/${id}/ (${inputs.join(', ')}).`,
      context: [
        `Method: ${m.procedure}`,
        ...(c.params && Object.keys(c.params).length ? [`Settings: ${JSON.stringify(c.params)}`] : []),
        ...(c.notes ? [c.notes] : []),
      ],
      output: { file: 'Results/output.csv', columns: c.columns },
      reference: { file: `{inputs.bench_references}/coverage/${id}/expected.csv`, keys: c.keys || [], tolerance: c.tolerance, exact: c.exact, source: c.source || m.validation?.[0]?.source },
      requires: inputs.map((f) => `{inputs.coverage}/${id}/${f}`),
    });
  }
  return tasks;
}

function buildPrompt(task, resolve) {
  return [
    resolve(task.prompt),
    '',
    ...(task.context || []).map(resolve),
    `Output: save the final table as ${task.output.file} (relative to this project) with exactly these columns: ${task.output.columns.join(', ')}.`,
    'Work without asking questions: make the choices that the data, the cited methods and any code given support, and state them briefly at the end.',
  ].join('\n');
}

// ── Inputs: a copy of the study repository without its results ──────────────
/**
 * git archive of the pinned commit, minus everything that holds results:
 * data/, results/, paper tables, figures and result sections, and any data
 * files (csv, parquet, npz, nc, images). The data and methods sections stay.
 */
export async function prepareRepoCopy(cfg, task) {
  if (!task.repo) return { dest: null, commit: null };
  const repoPath = cfg.inputs[task.repo.input];
  if (!repoPath) throw new Error(`experiments/config.json: inputs.${task.repo.input} is required by task ${task.id}`);
  const commit = execFileSync('git', ['-C', repoPath, 'rev-parse', task.repo.commit || 'HEAD'], { encoding: 'utf8' }).trim();
  const dest = path.join(cfg.workRoot, 'inputs', `${path.basename(repoPath)}-${commit.slice(0, 12)}`);
  if (await exists(path.join(dest, 'SANITIZED.md'))) return { dest, commit };
  await fs.mkdir(dest, { recursive: true });
  const tar = path.join(cfg.workRoot, 'inputs', `${commit.slice(0, 12)}.tar`);
  execFileSync('git', ['-C', repoPath, 'archive', '--format=tar', '-o', tar, commit]);
  execFileSync('tar', ['-xf', tar, '-C', dest]);
  await fs.rm(tar, { force: true });
  const removed = [];
  const rm = async (rel) => { if (await exists(path.join(dest, rel))) { await fs.rm(path.join(dest, rel), { recursive: true, force: true }); removed.push(rel); } };
  // task.repo.remove: paths that hold results; task.repo.keepSections: file-name
  // prefixes of paper/sections/* to keep (e.g. data and methods).
  for (const rel of task.repo.remove || ['data', 'results', 'paper/tables', 'paper/figures', 'paper/main.tex', 'paper/Makefile']) await rm(rel);
  const keep = task.repo.keepSections || [];
  for (const f of await fs.readdir(path.join(dest, 'paper', 'sections')).catch(() => [])) {
    if (!keep.some((k) => f.startsWith(k))) await rm(path.join('paper', 'sections', f));
  }
  const DATA_EXT = /\.(csv|parquet|npz|npy|nc|zarr|png|jpe?g|pdf|svg|pkl|xlsx?)$/i;
  const walk = async (dir) => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (DATA_EXT.test(e.name)) { await fs.rm(full); removed.push(path.relative(dest, full)); }
    }
  };
  await walk(dest);
  await fs.writeFile(path.join(dest, 'SANITIZED.md'),
    `# Experiment copy of ${repoPath}\n\nCommit ${commit}. Removed so that no run can read the published results:\n\n${removed.map((r) => `- ${r.replace(/\\/g, '/')}`).join('\n')}\n`);
  return { dest, commit };
}

// ── The user's library, set aside per run ───────────────────────────────────
async function stashLibrary(stashDir) {
  await fs.mkdir(stashDir, { recursive: true });
  await fs.mkdir(HC_HOME, { recursive: true });
  await fs.writeFile(STASH_MARKER, JSON.stringify({ stashDir, at: new Date().toISOString() }));
  for (const item of LIB_ITEMS) {
    const from = path.join(HC_HOME, item);
    if (await exists(from)) await fs.rename(from, path.join(stashDir, item));
  }
}

/** Put the user's library back; what the run left in it is moved to keepDir. */
async function restoreLibrary(stashDir, keepDir) {
  await fs.mkdir(keepDir, { recursive: true });
  for (const item of LIB_ITEMS) {
    const live = path.join(HC_HOME, item);
    if (await exists(live)) await fs.rename(live, path.join(keepDir, item));
    const saved = path.join(stashDir, item);
    if (await exists(saved)) await fs.rename(saved, live);
  }
  await fs.rm(STASH_MARKER, { force: true });
}

/** After a crash: restore a library left set aside by an unfinished run. */
export async function recoverLibrary() {
  if (!fsSync.existsSync(STASH_MARKER) || queue.running) return false;
  const { stashDir } = JSON.parse(await fs.readFile(STASH_MARKER, 'utf8'));
  await restoreLibrary(stashDir, path.join(stashDir, '..', 'library-after-recovery'));
  return true;
}

const learnedDir = (cfg, task, arm) => path.join(cfg.workRoot, 'learned', task, arm);

/**
 * A cold scaffold run that reproduced the published table keeps what it built:
 * its project skills (marked validated against that table), recipes, the
 * sources they import from, and registered datasets.
 */
async function captureLearned(cfg, run, projectPath, libraryAfter) {
  const dest = learnedDir(cfg, run.task, run.arm);
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(path.join(dest, 'skills'), { recursive: true });
  const copyDir = async (from, to) => { if (await exists(from)) await fs.cp(from, to, { recursive: true }); };
  await copyDir(path.join(libraryAfter, 'skills'), path.join(dest, 'skills'));
  await copyDir(path.join(projectPath, '.hydroclaw', 'skills'), path.join(dest, 'skills'));
  await copyDir(path.join(libraryAfter, 'recipes'), path.join(dest, 'recipes'));
  await copyDir(path.join(projectPath, '.hydroclaw', 'recipes'), path.join(dest, 'recipes'));
  await copyDir(path.join(libraryAfter, 'sources'), path.join(dest, 'sources'));
  if (await exists(path.join(libraryAfter, 'datasets.json'))) await fs.copyFile(path.join(libraryAfter, 'datasets.json'), path.join(dest, 'datasets.json'));
  const skills = [];
  for (const id of await fs.readdir(path.join(dest, 'skills')).catch(() => [])) {
    const mf = path.join(dest, 'skills', id, 'skill.json');
    if (!(await exists(mf))) continue;
    const m = JSON.parse(await fs.readFile(mf, 'utf8'));
    m.status = 'validated';
    m.validation = { against: `published table ${run.reference}`, metric: 'fraction of cells within tolerance', result: run.score.fraction.toFixed(3), date: new Date().toISOString().slice(0, 10), runId: run.id };
    await fs.writeFile(mf, JSON.stringify(m, null, 2));
    skills.push(id);
  }
  return skills;
}

async function installLearned(cfg, task, arm) {
  const src = learnedDir(cfg, task, arm);
  if (!(await exists(src))) return null;
  for (const item of LIB_ITEMS) {
    const from = path.join(src, item);
    if (await exists(from)) await fs.cp(from, path.join(HC_HOME, item), { recursive: true });
  }
  return (await fs.readdir(path.join(src, 'skills')).catch(() => []));
}

// Control runs: move HydroClaw's instructions and skill links out of the
// project (moving, not deleting: skill links are junctions to the install).
async function stripScaffold(projectPath, keepDir) {
  await fs.mkdir(keepDir, { recursive: true });
  for (const rel of ['.claude', '.agents', '.gemini', '.cursor', 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
    const p = path.join(projectPath, rel);
    if (await exists(p)) await fs.rename(p, path.join(keepDir, rel));
  }
}

// ── Running one arm ─────────────────────────────────────────────────────────
function collector() {
  const c = { sessionId: null, result: null, error: null, toolCalls: {}, usageById: new Map(), messageIds: new Set(), assistantTurns: 0, finalText: '' };
  c.writer = {
    send(msg) {
      if (msg.type === 'session-created' && msg.sessionId) c.sessionId = msg.sessionId;
      if (msg.type === 'claude-error') c.error = msg.error;
      if (msg.type !== 'claude-response') return;
      const d = msg.data || {};
      if (d.type === 'result') c.result = d;
      const m = d.message;
      if (d.type === 'assistant' && m) {
        // The SDK can emit one message per content block with the same id and usage.
        if (m.id && m.usage) c.usageById.set(m.id, m.usage);
        if (!m.id || !c.messageIds.has(m.id)) { c.assistantTurns += 1; if (m.id) c.messageIds.add(m.id); }
        for (const part of m.content || []) {
          if (part.type === 'tool_use') c.toolCalls[part.name] = (c.toolCalls[part.name] || 0) + 1;
          if (part.type === 'text' && part.text) c.finalText = part.text;
        }
      }
    },
    setSessionId(id) { if (!c.sessionId) c.sessionId = id; },
  };
  return c;
}

async function runArm(arm, prompt, projectPath, cfg, c) {
  const spec = ARMS[arm];
  if (spec.kind === 'claude') {
    return queryClaudeSDK(prompt, {
      cwd: projectPath,
      projectPath,
      model: cfg.claudeModel,
      isolated: true,
      scaffold: spec.scaffold,
      maxTurns: cfg.maxTurns,
      sessionMode: 'research',
      toolsSettings: {
        skipPermissions: true,
        allowedTools: [],
        disallowedTools: spec.scaffold ? [...CLAUDE_EXEC_TOOLS, ...CLAUDE_ALWAYS_OFF] : CLAUDE_ALWAYS_OFF,
      },
    }, c.writer).catch((e) => { c.error = c.error || e.message; });
  }
  if (!cfg.endpointId) throw new Error('experiments/config.json: set "endpointId" (a saved custom endpoint) to run endpoint arms');
  const allowTools = spec.scaffold
    ? (await listTools()).map((t) => t.name).filter((n) => n !== 'write_file')
    : ['list_files', 'read_file', 'write_file', 'run_python'];
  return runAgent(prompt, { projectPath, provider: 'openai-compatible', endpointId: cfg.endpointId, allowTools, sessionMode: 'research' }, c.writer);
}

async function usageTotals(projectPath) {
  const raw = await fs.readFile(path.join(projectPath, '.hydroclaw', 'usage.jsonl'), 'utf8').catch(() => '');
  const t = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
  for (const line of raw.split(/\r?\n/).filter(Boolean)) {
    try {
      const u = JSON.parse(line);
      for (const k of Object.keys(t)) t[k] += Number(u[k] || 0);
    } catch { /* skip */ }
  }
  return t;
}

function sumAssistantUsage(c) {
  const t = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
  for (const u of c.usageById.values()) {
    t.input += u.input_tokens || 0;
    t.output += u.output_tokens || 0;
    t.cacheRead += u.cache_read_input_tokens || 0;
    t.cacheCreation += u.cache_creation_input_tokens || 0;
  }
  return t;
}

const weighted = (t) => Math.round(t.input + t.output + t.cacheCreation + 0.1 * t.cacheRead);

async function executeRun(run, cfg, userId) {
  const tasks = await loadTasks();
  const task = tasks.find((t) => t.id === run.task);
  if (!task) throw new Error(`Unknown task ${run.task}`);
  const { dest: repoCopy, commit } = await prepareRepoCopy(cfg, task);
  const resolve = resolver(task, cfg, repoCopy);
  const runDir = path.join(cfg.workRoot, run.batch, slug(`${run.task}__${run.arm}__${run.condition}__r${run.rep}`));
  const projectPath = path.join(runDir, 'project');
  const sideDir = path.join(runDir, '_harness');
  await fs.mkdir(projectPath, { recursive: true });
  await addProjectManually(projectPath, `exp ${run.task} ${run.arm} ${run.condition} r${run.rep}`, userId);
  if (!ARMS[run.arm].scaffold) await stripScaffold(projectPath, path.join(sideDir, 'scaffold-removed'));
  else await writeProjectTemplates(projectPath);

  const stashDir = path.join(sideDir, 'library-stash');
  await stashLibrary(stashDir);
  let learnedSkills = null;
  const c = collector();
  const started = Date.now();
  let timedOut = false;
  try {
    if (run.condition === 'warm') {
      learnedSkills = await installLearned(cfg, run.task, run.arm);
      if (!learnedSkills) throw new Error(`No learned library for ${run.task}/${run.arm}: run a passing cold run first`);
    }
    const prompt = buildPrompt(task, resolve);
    await fs.writeFile(path.join(sideDir, 'prompt.md'), prompt);
    const timer = setTimeout(() => {
      timedOut = true;
      if (!c.sessionId) return;
      if (ARMS[run.arm].kind === 'claude') abortClaudeSDKSession(c.sessionId); else abortAgentSession(c.sessionId);
    }, cfg.timeoutMin * 60000);
    await runArm(run.arm, prompt, projectPath, cfg, c);
    clearTimeout(timer);
  } catch (e) {
    c.error = c.error || e.message;
  }
  const wallSec = Math.round((Date.now() - started) / 1000);
  const libraryAfter = path.join(sideDir, 'library-after');
  await restoreLibrary(stashDir, libraryAfter);

  const metered = await usageTotals(projectPath);
  const tokens = metered.input + metered.output > 0 ? metered : sumAssistantUsage(c);
  const study = await usageSummary(projectPath).catch(() => null);
  let score;
  try { score = await scoreRun(task, projectPath, resolve(task.reference.file)); } catch (e) { score = { found: false, error: e.message, fraction: 0 }; }
  const runRecords = (await fs.readdir(path.join(projectPath, '.hydroclaw', 'runs')).catch(() => [])).length;
  const induced = (await fs.readdir(path.join(projectPath, '.hydroclaw', 'skills')).catch(() => [])).length;

  const record = {
    ...run,
    reference: task.reference.file,
    difficulty: task.difficulty,
    model: ARMS[run.arm].kind === 'claude' ? cfg.claudeModel : cfg.endpointId,
    repoCommit: commit,
    projectPath,
    sessionId: c.sessionId,
    wallSec,
    timedOut,
    error: c.error,
    turns: c.result?.num_turns ?? c.assistantTurns,
    toolCalls: c.toolCalls,
    toolCallsTotal: Object.values(c.toolCalls).reduce((a, b) => a + b, 0),
    tokens: { ...tokens, weighted: weighted(tokens) },
    costUsd: c.result?.total_cost_usd ?? null,
    modelsUsed: Object.keys(c.result?.modelUsage || {}),
    hydroclawUsage: study ? { total: study.total, byStage: Object.fromEntries(Object.entries(study.byStage || {}).map(([k, v]) => [k, v.weighted])) } : null,
    runRecords,
    inducedSkills: induced,
    learnedSkillsInstalled: learnedSkills,
    score,
    finalText: c.finalText.slice(0, 2000),
    finishedAt: new Date().toISOString(),
  };
  if (run.condition === 'cold' && ARMS[run.arm].scaffold && score.fraction >= cfg.promoteThreshold) {
    record.learned = await captureLearned(cfg, record, projectPath, libraryAfter);
  }
  await fs.writeFile(path.join(sideDir, 'run.json'), JSON.stringify(record, null, 2));
  await fs.appendFile(path.join(cfg.workRoot, 'results.jsonl'), `${JSON.stringify(record)}\n`);
  return record;
}

// ── Queue (one run at a time: runs share the user's library) ────────────────
const queue = { items: [], running: null, done: [] };

export function queueStatus() {
  return {
    running: queue.running,
    pending: queue.items.map(({ run }) => run),
    done: queue.done.slice(-50).map((r) => ({ id: r.id, task: r.task, arm: r.arm, condition: r.condition, rep: r.rep, fraction: r.score?.fraction, tokens: r.tokens?.weighted, wallSec: r.wallSec, error: r.error })),
  };
}

async function pump() {
  if (queue.running || !queue.items.length) return;
  const { run, cfg, userId } = queue.items.shift();
  queue.running = { ...run, startedAt: new Date().toISOString() };
  try {
    queue.done.push(await executeRun(run, cfg, userId));
  } catch (e) {
    queue.done.push({ ...run, error: e.message });
  } finally {
    queue.running = null;
    setImmediate(pump);
  }
}

/** Queue tasks × arms × conditions × reps. Cold runs are queued before warm ones. */
export async function enqueue({ tasks, arms, conditions = ['cold'], reps = 1 }, userId) {
  const cfg = await readConfig();
  const all = await loadTasks();
  const taskIds = tasks?.length ? tasks : all.map((t) => t.id);
  for (const t of taskIds) if (!all.some((x) => x.id === t)) throw new Error(`Unknown task ${t}`);
  const armIds = arms?.length ? arms : Object.keys(ARMS);
  for (const a of armIds) if (!ARMS[a]) throw new Error(`Unknown arm ${a}; arms: ${Object.keys(ARMS).join(', ')}`);
  for (const k of conditions) if (!CONDITIONS.includes(k)) throw new Error(`Unknown condition ${k}`);
  const batch = `batch-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  const runs = [];
  for (const condition of CONDITIONS.filter((k) => conditions.includes(k))) {
    for (const task of taskIds) {
      for (const arm of armIds) {
        if (condition === 'warm' && !ARMS[arm].scaffold) continue; // nothing to reuse without the scaffold
        for (let rep = 1; rep <= reps; rep += 1) {
          const run = { id: crypto.randomUUID().slice(0, 8), batch, task, arm, condition, rep };
          queue.items.push({ run, cfg, userId });
          runs.push(run);
        }
      }
    }
  }
  setImmediate(pump);
  return { batch, queued: runs.length, runs };
}

// For tests.
export const _internals = { stashLibrary, restoreLibrary, stripScaffold, captureLearned, installLearned, buildPrompt, resolver };

/** Check every task's inputs, reference file and repository copy without running anything. */
export async function prepareAll() {
  const cfg = await readConfig();
  const out = [];
  for (const task of await loadTasks()) {
    try {
      const { dest, commit } = await prepareRepoCopy(cfg, task);
      const resolve = resolver(task, cfg, dest);
      buildPrompt(task, resolve);
      const ref = resolve(task.reference.file);
      if (!(await exists(ref))) throw new Error(`reference not found: ${ref}`);
      const missing = [];
      for (const r of task.requires || []) if (!(await exists(resolve(r)))) missing.push(resolve(r));
      if (missing.length) throw new Error(`input not found: ${missing.join(', ')}`);
      out.push({ task: task.id, ok: true, sites: task.sites?.length || null, repoCopy: dest, commit });
    } catch (e) {
      out.push({ task: task.id, ok: false, error: e.message });
    }
  }
  return out;
}

export async function readResults() {
  const cfg = await readConfig();
  const raw = await fs.readFile(path.join(cfg.workRoot, 'results.jsonl'), 'utf8').catch(() => '');
  return raw.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
