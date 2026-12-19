/**
 * server/utils/usage.js
 * ─────────────────────
 * Token metering and budgets per project, so building a study can't quietly
 * exhaust a user's tokens.
 *
 *  - The agent bridges (claude-sdk.js, openai-codex.js, gemini-cli.js) call
 *    recordUsage() once per completed turn with the provider's own counts.
 *  - Each turn is attributed to the project's current study stage
 *    (.hydroclaw/stage.json), which the planning API updates as the work
 *    moves (scope → induction → analysis → manuscript).
 *  - Spending: a study is expected to cost what its plans estimate (planTokenEstimate). A turn pauses near that
 *    cost and says what was spent; the user's next message continues it. Only a hard cap refuses (the user's own,
 *    ~/.hydroclaw/config.json tokenBudget.total or .hydroclaw/budget.json, else four times the estimate).
 *    startTurnGuard() checks during a turn; turnWatch.js stops loops whatever they cost.
 *
 * "Weighted" tokens count cache reads at 0.1, matching how cached context is
 * priced relative to fresh input, so long sessions aren't over-counted.
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { recordHeadroomSavings } from './headroom.js';

export const STAGES = ['scope', 'data', 'induction', 'analysis', 'manuscript', 'other'];
const CACHE_READ_WEIGHT = 0.1;


const hc = (projectPath, ...p) => path.join(projectPath, '.hydroclaw', ...p);

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

/** The stage (and, for analysis work, the question) the next agent turns count toward. */
export async function setStage(projectPath, stage, question) {
  if (!projectPath || !STAGES.includes(stage)) return;
  await fs.mkdir(hc(projectPath), { recursive: true });
  await fs.writeFile(hc(projectPath, 'stage.json'), JSON.stringify({ stage, ...(question ? { question } : {}), at: new Date().toISOString() }));
}

export async function currentStage(projectPath) {
  return (await readJson(hc(projectPath, 'stage.json'), {})).stage || 'other';
}

const weighted = (u) => (u.input || 0) + (u.output || 0) + (u.cacheCreation || 0) + CACHE_READ_WEIGHT * (u.cacheRead || 0);

/**
 * Record one completed agent turn. Never throws: metering must not break chat.
 * @param {string} projectPath
 * @param {{provider: string, input?: number, output?: number, cacheRead?: number, cacheCreation?: number}} usage
 *   input excludes cached tokens (cacheRead); OpenAI-style counts that include them are split by the caller.
 */
export async function recordUsage(projectPath, usage) {
  try {
    if (!projectPath) return;
    await fs.access(hc(projectPath)).catch(() => fs.mkdir(hc(projectPath), { recursive: true }));
    const current = await readJson(hc(projectPath, 'stage.json'), {});
    const entry = {
      at: new Date().toISOString(),
      stage: current.stage || 'other',
      ...(current.question ? { question: current.question } : {}),
      provider: usage.provider,
      ...(usage.model ? { model: usage.model } : {}),
      input: usage.input || 0,
      output: usage.output || 0,
      cacheRead: usage.cacheRead || 0,
      cacheCreation: usage.cacheCreation || 0,
      // partial: a turn cut short, counted from its steps' totals (not split by kind).
      ...(usage.partial ? { partial: true } : {}),
      v: 2,
    };
    entry.weighted = Math.round(weighted(entry));
    await fs.appendFile(hc(projectPath, 'usage.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8');
    // What Headroom saved on the study during this turn (.hydroclaw/compression.jsonl).
    recordHeadroomSavings(projectPath, entry.input + entry.cacheRead + entry.cacheCreation);
  } catch (err) {
    console.error('[usage] record failed:', err.message);
  }
}

// ── What a study is expected to cost, and when to pause ─────────────────────────────────────────────────────────
// A fixed token cap knows nothing about the work: it let a looping turn spend millions and stopped a lean study
// half-way. The expected cost comes from the study's plans instead (planTokenEstimate, written into each plan by
// the planner): scoping, each question's analysis by its steps and the places they run at, and the manuscript. At
// about that cost (x1.25) a turn pauses and says what was spent; the user's next message continues it with a
// further half of the estimate. A hard cap, far above the estimate, is the only refusal: the user's own cap
// (set_budget / the study page) when there is one, else four times the estimate (at least 1.5M weighted tokens).
// Loops are stopped earlier, by what the agent does rather than what it costs (turnWatch.js).
const SCOPE_TOKENS = 40000;
const NO_PLAN_TOKENS = 150000;           // before any plan: scoping, finding data, planning
const MANUSCRIPT_TOKENS = (sections = 9) => 30000 + 25000 * sections;
const PAUSE_FACTOR = 1.25;
const CONTINUE_FACTOR = 0.5;
const HARD_CAP_FACTOR = 4;
const HARD_CAP_MIN = 1500000;

/** The analysis cost of one plan: a base, each distinct step, and each further place a step runs at. */
export function planTokenEstimate(steps = []) {
  const active = steps.filter((s) => s.status !== 'skipped');
  const base = new Set(active.map((s) => s.baseId || s.id)).size;
  const extra = Math.max(0, active.length - base);
  return { analysis: 60000 + 10000 * base + 300 * extra, steps: base, runs: active.length };
}

async function studyEstimate(projectPath) {
  const dir = hc(projectPath, 'questions');
  let analysis = 0;
  let plans = 0;
  for (const q of await fs.readdir(dir).catch(() => [])) {
    const plan = await readJson(path.join(dir, q, 'plan.json'), null);
    if (!plan?.steps) continue;
    plans += 1;
    analysis += plan.tokenEstimate?.analysis || planTokenEstimate(plan.steps).analysis;
  }
  if (!plans) return { total: NO_PLAN_TOKENS, scope: SCOPE_TOKENS, analysis: 0, manuscript: 0, from: 'no plan yet' };
  const manuscript = MANUSCRIPT_TOKENS();
  return { total: SCOPE_TOKENS + analysis + manuscript, scope: SCOPE_TOKENS, analysis, manuscript, from: `${plans} plan${plans > 1 ? 's' : ''}` };
}

const spendFile = (projectPath) => hc(projectPath, 'spend.json');

export async function getBudget(projectPath) {
  const global = (await readJson(path.join(os.homedir(), '.hydroclaw', 'config.json'), {})).tokenBudget || {};
  const project = projectPath ? await readJson(hc(projectPath, 'budget.json'), {}) : {};
  const cap = project.total ?? global.total ?? null;
  const estimate = projectPath ? await studyEstimate(projectPath) : { total: NO_PLAN_TOKENS, from: 'no study' };
  const spend = projectPath ? await readJson(spendFile(projectPath), {}) : {};
  const extended = (spend.continues || []).reduce((t, c) => t + (c.tokens || 0), 0);
  const hardCap = cap ?? Math.max(HARD_CAP_FACTOR * estimate.total, HARD_CAP_MIN);
  const limit = Math.min(Math.round(PAUSE_FACTOR * estimate.total) + extended, hardCap);
  return {
    // total: where the next pause is (the Study page and older readers show it as "the budget")
    total: limit, limit, estimate: estimate.total, estimateParts: estimate, hardCap, extended,
    continues: (spend.continues || []).length,
    source: cap != null ? 'hard cap set by the user' : `estimated from ${estimate.from}`,
    perStage: {},
  };
}

/** The user's own hard cap (the study page or set_budget at their request). */
export async function setBudget(projectPath, budget) {
  await fs.mkdir(hc(projectPath), { recursive: true });
  const prev = await readJson(hc(projectPath, 'budget.json'), {});
  const next = { ...prev, ...(budget.total != null ? { total: budget.total } : {}) };
  await fs.writeFile(hc(projectPath, 'budget.json'), JSON.stringify(next, null, 2));
  return getBudget(projectPath);
}

/** Totals per stage and overall, against the expected cost. */
export async function usageSummary(projectPath) {
  const raw = await fs.readFile(hc(projectPath, 'usage.jsonl'), 'utf8').catch(() => '');
  const byStage = Object.fromEntries(STAGES.map((s) => [s, { weighted: 0, input: 0, output: 0, cacheRead: 0, turns: 0 }]));
  const byQuestion = {};
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    // Codex entries before v2 kept OpenAI's input, which already includes the
    // cached tokens, so cache reads were counted twice.
    if (!e.v && e.provider === 'codex' && e.cacheRead && e.input >= e.cacheRead) {
      e.input -= e.cacheRead;
      e.weighted = weighted(e);
    }
    const s = byStage[e.stage] || byStage.other;
    s.weighted += e.weighted || 0;
    s.input += e.input || 0;
    s.output += e.output || 0;
    s.cacheRead += e.cacheRead || 0;
    s.turns += 1;
    if (e.question) byQuestion[e.question] = (byQuestion[e.question] || 0) + (e.weighted || 0);
  }
  const budget = await getBudget(projectPath);
  const total = Object.values(byStage).reduce((t, s) => t + s.weighted, 0);
  return {
    total: Math.round(total),
    budget,
    remaining: Math.max(0, budget.limit - Math.round(total)),
    paused: Math.round(total) >= budget.limit,
    byStage: Object.fromEntries(Object.entries(byStage).map(([k, v]) => [k, { ...v, weighted: Math.round(v.weighted), budget: null }])),
    byQuestion: Object.fromEntries(Object.entries(byQuestion).map(([k, v]) => [k, Math.round(v)])),
  };
}

const K = (n) => `${Math.round(n / 1000).toLocaleString()}K`;
const spentOn = (u) => Object.entries(u.byStage).filter(([, v]) => v.weighted > 0).sort((a, b) => b[1].weighted - a[1].weighted)
  .map(([k, v]) => `${k === 'other' ? 'not tied to a stage' : k} ${K(v.weighted)}`).join(', ');

/**
 * Whether a new request may start, called before the agent is started: past the hard cap it is refused (the
 * message). Past the pause point a request goes ahead; startTurnGuard records it as the user's go-ahead.
 * Folders that are not studies (no usage recorded) are never refused.
 */
export async function requestBlocked(projectPath) {
  if (!projectPath) return null;
  try { await fs.access(hc(projectPath, 'usage.jsonl')); } catch { return null; }
  const u = await usageSummary(projectPath);
  if (u.total >= u.budget.hardCap) {
    return `This study has reached its hard cap (${K(u.total)} of ${K(u.budget.hardCap)} weighted tokens, about ${(u.total / u.budget.estimate).toFixed(1)} times what its plan is expected to cost), so the request was not sent. Spent on: ${spentOn(u)}. Look at what used it on the study page; raise the cap there if the work needs it.`;
  }
  return null;
}

/**
 * A turn that starts past the pause point was started by the user's message, which is the go-ahead: the study
 * continues with a further half of its estimate (recorded in .hydroclaw/spend.json). This runs at the start of
 * every turn, whichever way the turn was started (chat, API, another launcher). Returns the summary to guard with.
 */
async function continuePaused(projectPath, u) {
  if (u.total < u.budget.limit || u.total >= u.budget.hardCap) return u;
  const spend = await readJson(spendFile(projectPath), {});
  const tokens = Math.max(Math.round(CONTINUE_FACTOR * u.budget.estimate), 100000);
  spend.continues = [...(spend.continues || []), { at: new Date().toISOString(), atTotal: u.total, tokens }];
  await fs.writeFile(spendFile(projectPath), JSON.stringify(spend, null, 1));
  return usageSummary(projectPath);
}

/**
 * Checks during a turn, so one turn can't run far past what the study is expected to cost (a turn is recorded
 * only when it ends). Each provider passes the turn's running counts as they arrive; over() returns the message
 * to pause with once the study passes its pause point, or its hard cap. Only studies (a folder with
 * workflow_brief.json) are guarded; elsewhere this returns null. HYDROCLAW_TURN_GUARD=0 turns it off.
 * @returns {Promise<null | { over(turn: {input?, output?, cacheRead?, cacheCreation?}): string | null }>}
 */
export async function startTurnGuard(projectPath) {
  if (!projectPath) return null;
  try { await fs.access(path.join(projectPath, 'workflow_brief.json')); } catch { return null; }
  if (process.env.HYDROCLAW_TURN_GUARD === '0') return null;
  const u = await usageSummary(projectPath).then((x) => continuePaused(projectPath, x)).catch(() => null);
  if (!u) return null;
  let tripped = false;
  return {
    over(turn) {
      if (tripped) return null;
      const spent = Math.round(weighted(turn || {}));
      const now = u.total + spent;
      if (now < u.budget.limit) return null;
      tripped = true;
      const more = Math.max(Math.round(CONTINUE_FACTOR * u.budget.estimate), 100000);
      if (now >= u.budget.hardCap) {
        return `Stopped at the study's hard cap (${K(now)} of ${K(u.budget.hardCap)} weighted tokens, ${K(spent)} in this turn). The work so far is saved.`;
      }
      return `Paused: the study has used about what its plan is expected to cost (${K(now)} weighted tokens; estimate ${K(u.budget.estimate)}, ${u.budget.source}; ${K(spent)} in this turn; before it: ${spentOn(u) || 'nothing'}). The work so far is saved. Send any message to continue: that allows about ${K(more)} more.`;
    },
  };
}

/** Whether token-heavy work may start (planning, induction): only the hard cap refuses. */
export async function checkBudget(projectPath, stage) {
  const u = await usageSummary(projectPath);
  if (u.total >= u.budget.hardCap) {
    return { ok: false, message: `This study has reached its hard cap (${K(u.total)} of ${K(u.budget.hardCap)} weighted tokens). Stop and tell the user what used it; only they can raise the cap.` };
  }
  return { ok: true, remaining: u.remaining, estimate: u.budget.estimate, paused: u.paused, stage };
}
