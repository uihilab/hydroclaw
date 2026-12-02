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
 *  - Budgets: a global default (~/.hydroclaw/config.json → tokenBudget) with
 *    a per-project override (.hydroclaw/budget.json). checkBudget() is called
 *    before token-heavy steps; over budget, tools tell the agent to stop and
 *    ask the user instead of continuing.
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

// Defaults are deliberately modest; a project or the user can raise them.
const DEFAULT_BUDGET = { total: 400000, perStage: { scope: 20000, data: 30000, induction: 120000, analysis: 80000, manuscript: 120000, other: 60000 } };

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

export async function getBudget(projectPath) {
  const global = (await readJson(path.join(os.homedir(), '.hydroclaw', 'config.json'), {})).tokenBudget || {};
  const project = projectPath ? await readJson(hc(projectPath, 'budget.json'), {}) : {};
  return {
    total: project.total ?? global.total ?? DEFAULT_BUDGET.total,
    perStage: { ...DEFAULT_BUDGET.perStage, ...(global.perStage || {}), ...(project.perStage || {}) },
    source: Object.keys(project).length ? 'project' : Object.keys(global).length ? 'user' : 'default',
  };
}

export async function setBudget(projectPath, budget) {
  await fs.mkdir(hc(projectPath), { recursive: true });
  const prev = await readJson(hc(projectPath, 'budget.json'), {});
  const next = { ...prev, ...budget, perStage: { ...(prev.perStage || {}), ...(budget.perStage || {}) } };
  await fs.writeFile(hc(projectPath, 'budget.json'), JSON.stringify(next, null, 2));
  return getBudget(projectPath);
}

/** Totals per stage and overall, against the budget. */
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
    remaining: Math.max(0, budget.total - Math.round(total)),
    byStage: Object.fromEntries(Object.entries(byStage).map(([k, v]) => [k, {
      ...v, weighted: Math.round(v.weighted), budget: budget.perStage[k] ?? null,
    }])),
    byQuestion: Object.fromEntries(Object.entries(byQuestion).map(([k, v]) => [k, Math.round(v)])),
  };
}

/**
 * The message to show instead of starting an agent request on a study whose
 * total budget is used up, or null. A refused request costs nothing; an agent
 * would spend tokens just to read the budget and stop. Folders that are not
 * studies (no usage recorded) are never refused.
 */
export async function requestBlocked(projectPath) {
  if (!projectPath) return null;
  try { await fs.access(hc(projectPath, 'usage.jsonl')); } catch { return null; }
  const u = await usageSummary(projectPath);
  if (u.total < u.budget.total) return null;
  return `This study has used its token budget (${u.total.toLocaleString()} of ${u.budget.total.toLocaleString()} weighted tokens), so the request was not sent to the agent. Raise the budget on the study page to continue.`;
}

/**
 * Whether a stage still has budget. Returns { ok, message } — the message is
 * what a tool returns to the agent when it should stop and ask the user.
 */
export async function checkBudget(projectPath, stage) {
  const u = await usageSummary(projectPath);
  const s = u.byStage[stage] || u.byStage.other;
  if (u.total >= u.budget.total) {
    return { ok: false, message: `Token budget for this project is used up (${u.total.toLocaleString()} of ${u.budget.total.toLocaleString()} weighted tokens). Stop and ask the user whether to raise it (set_budget) before continuing.` };
  }
  if (s.budget != null && s.weighted >= s.budget) {
    return { ok: false, message: `The ${stage} stage has used its token budget (${s.weighted.toLocaleString()} of ${s.budget.toLocaleString()}). Stop and ask the user whether to raise it (set_budget) or simplify the request.` };
  }
  return { ok: true, remaining: u.remaining, stageRemaining: s.budget != null ? s.budget - s.weighted : null };
}
