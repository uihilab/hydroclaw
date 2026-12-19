import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Direct client for the HydroClaw server's compute executors. The calling
// agent picks the skill and params itself; there is no nested model call
// here (the old execute_hydro_task path spun up a second full agent session
// per step just to classify intent, ~20-30K tokens each).

const SERVER_URL = process.env.HYDROCLAW_SERVER_URL || 'http://localhost:3100';
// The agent token: the server re-mints it daily into ~/.hydroclaw/agent-token (7-day expiry), so it
// is read from there on each call; the environment copy only serves a session the server started.
const TOKEN_FILE = process.env.HYDROCLAW_TOKEN_FILE || path.join(os.homedir(), '.hydroclaw', 'agent-token');
function agentToken(): string {
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return process.env.HYDROCLAW_INTERNAL_TOKEN || ''; }
}
// Tool output is paid for on every later turn of the conversation, so results
// come back as compact summaries that point to the full run record on disk.
const RESULT_CHARS = 1800;
const PIPELINE_TASK_CHARS = 500;
const STDERR_TAIL_CHARS = 800;

function headers(): Record<string, string> {
  const token = agentToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  runtime: string;
  params: { required?: string[]; optional?: string[]; defaults?: Record<string, unknown> } & Record<string, unknown>;
}

export interface RunResult {
  ok: boolean;
  skill: string;
  // The skill's own final JSON line — its real result (statistics, output_file, claim_result).
  result?: unknown;
  error?: string;
  stderr_tail?: string;
  provenance_file?: string;
}

// ── Project scope (Scope Confirmation Gate) ─────────────────────────────────
interface Spatial { lat_min: number; lat_max: number; lon_min: number; lon_max: number; crs?: string }

function loadConfirmedSpatial(projectPath: string): Spatial | null {
  try {
    const brief = JSON.parse(fs.readFileSync(path.join(projectPath, 'workflow_brief.json'), 'utf8'));
    return brief.scopeConfirmed && brief.spatial ? brief.spatial : null;
  } catch {
    return null;
  }
}

// A skill that takes a bbox must not silently fall back to a script-internal
// default region: use the explicit param, else the project's confirmed scope,
// else refuse.
function applyBboxGate(skill: SkillSummary, params: Record<string, unknown>, projectPath: string): string | null {
  const props = (skill.params as any)?.properties || {};
  const needsBbox = 'bbox' in props || (skill.params?.required || []).includes('bbox');
  if (!needsBbox || params.bbox) return null;
  const s = loadConfirmedSpatial(projectPath);
  if (s) {
    params.bbox = { latMin: s.lat_min, latMax: s.lat_max, lonMin: s.lon_min, lonMax: s.lon_max };
    return null;
  }
  return `Skill '${skill.id}' needs a bounding box and none was given; this project has no confirmed study region (workflow_brief.json scopeConfirmed is not true). Ask the user for the study region, record it, then retry. Do not guess one.`;
}

// ── Registry ────────────────────────────────────────────────────────────────
const _registry = new Map<string, SkillSummary[]>();

export async function listSkills(projectPath?: string): Promise<SkillSummary[]> {
  const key = projectPath || '';
  if (_registry.has(key)) return _registry.get(key)!;
  const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
  const res = await fetch(`${SERVER_URL}/api/hydro-fetch/skills${q}`, { headers: headers() });
  if (!res.ok) throw new Error(`Failed to list compute skills: HTTP ${res.status}`);
  const data = await res.json();
  _registry.set(key, data.skills || []);
  return _registry.get(key)!;
}

function forgetSkills() {
  _registry.clear();
}

// ── Single skill ────────────────────────────────────────────────────────────
function clip(value: unknown, max: number): unknown {
  const text = JSON.stringify(value);
  if (text === undefined || text.length <= max) return value;
  return { clipped: true, preview: text.slice(0, max) };
}

/**
 * Keep what an agent needs to report and decide: status, files, typed
 * metrics, small tables, failed checks and short scalar fields. Everything
 * else stays in the run record (provenance_file).
 */
function compact(result: any, max = RESULT_CHARS): unknown {
  if (!result || typeof result !== 'object') return result;
  const out: Record<string, unknown> = {};
  for (const k of ['type', 'message', 'method', 'output_file']) if (result[k] != null) out[k] = result[k];
  if (Array.isArray(result.outputs)) out.outputs = result.outputs.slice(0, 6);
  if (result.metrics) out.metrics = Object.fromEntries(Object.entries(result.metrics).slice(0, 12));
  if (Array.isArray(result.tables)) {
    out.tables = result.tables.slice(0, 3).map((t: any) => ({ id: t.id, file: t.file, columns: t.columns, rows: Array.isArray(t.rows) ? t.rows.slice(0, 8) : undefined }));
  }
  if (Array.isArray(result.figures)) out.figures = result.figures.map((f: any) => f.file);
  if (result.claim_result && typeof result.claim_result === 'object') {
    const failed = Object.entries(result.claim_result).filter(([, v]) => v === false).map(([k]) => k);
    out.checks = failed.length ? { failed } : 'all passed';
  }
  let extra = 0;
  for (const [k, v] of Object.entries(result)) {
    if (k in out || ['claim_result', 'tables', 'figures', 'metrics', 'outputs', 'script_sha256'].includes(k)) continue;
    const short = typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 120)
      || (v && typeof v === 'object' && JSON.stringify(v).length <= 240);
    if (short && extra < 16) { out[k] = v; extra += 1; }
  }
  return clip(out, max);
}

export async function runSkill(skillId: string, params: Record<string, unknown>, projectPath: string): Promise<RunResult> {
  const registry = await listSkills(projectPath);
  const skill = registry.find((s) => s.id === skillId);
  if (!skill) {
    return { ok: false, skill: skillId, error: `No compute skill '${skillId}'. Registered skills: ${registry.map((s) => s.id).join(', ')}` };
  }

  const payload = { ...params };
  const gateError = applyBboxGate(skill, payload, projectPath);
  if (gateError) return { ok: false, skill: skillId, error: gateError };

  const res = await fetch(`${SERVER_URL}/api/hydro-fetch/run`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ skillId, projectPath, payload }),
  });

  // Pre-flight failures (bad params, missing runtime/packages) come back as plain JSON, not SSE.
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return { ok: false, skill: skillId, error: body.error || `HTTP ${res.status}` };
  }

  const events = (await res.text())
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } })
    .filter((e): e is any => e !== null);

  // The executor's own terminal event is authoritative for success; the
  // skill's last {type: complete|error} line carries the actual result.
  const terminal = [...events].reverse().find((e) => ['job_complete', 'job_error', 'timeout'].includes(e.type));
  const skillFinal = [...events].reverse().find((e) => e.type === 'complete' || e.type === 'error');
  const stderr = events.filter((e) => e.type === 'stderr').map((e) => e.line).join('\n');
  const provenance = events.find((e) => e.type === 'provenance')?.file;

  const ok = terminal?.type === 'job_complete' && skillFinal?.type !== 'error';
  const out: RunResult = { ok, skill: skillId, result: compact(skillFinal), provenance_file: provenance };
  if (!ok) {
    out.error = skillFinal?.type === 'error'
      ? skillFinal.message
      : terminal?.message || 'Skill ended without a terminal event';
    if (stderr) out.stderr_tail = stderr.slice(-STDERR_TAIL_CHARS);
  }
  return out;
}

// ── Pipeline (DAG) ──────────────────────────────────────────────────────────
export interface PipelineTask {
  id: string;
  skill: string;
  params?: Record<string, unknown> | undefined;
  dependsOn?: string[] | undefined;
  claimChecks?: string[] | undefined;
}

export async function runPipeline(
  tasks: PipelineTask[],
  projectPath: string,
  objective: string,
  maxWallTimeMin = 60,
): Promise<unknown> {
  const registry = await listSkills(projectPath);
  for (const t of tasks) {
    const skill = registry.find((s) => s.id === t.skill);
    if (!skill) return { ok: false, error: `Task '${t.id}': no compute skill '${t.skill}'` };
    const params = { ...(t.params || {}) };
    const gateError = applyBboxGate(skill, params, projectPath);
    if (gateError) return { ok: false, error: `Task '${t.id}': ${gateError}` };
    t.params = params;
  }

  const launch = await fetch(`${SERVER_URL}/api/hydro-swarm/launch`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ objective, projectPath, tasks, budget: { maxWorkers: 4, maxWallTimeMin } }),
  });
  const launched = await launch.json().catch(() => ({}));
  if (!launch.ok) return { ok: false, error: launched.error || `HTTP ${launch.status}` };
  return waitForPipeline(launched.swarmId, projectPath, maxWallTimeMin);
}

/** An error with its ids, numbers and paths taken out, so the same failure at thirty gages reads as one. */
export const errorSignature = (e: unknown) => String(e || '').replace(/[A-Za-z]:\\[^\s'"]+|\/[\w./-]+/g, '<path>').replace(/\d+(\.\d+)?/g, '#').slice(0, 200);

/** Failed or skipped steps, one entry per distinct error: an example in full, how many share it and their ids. */
function sameFailures(failed: any[], brief: (t: any) => any) {
  const groups = new Map<string, any[]>();
  for (const t of failed) {
    const k = `${t.status}|${errorSignature(t.error)}`;
    groups.set(k, [...(groups.get(k) || []), t]);
  }
  return [...groups.values()].slice(0, 10).map((ts) => ts.length === 1 ? brief(ts[0])
    : { ...brief(ts[0]), same_error_in: ts.length, ids: ts.map((t) => t.id).slice(0, 40) });
}

// Polls a pipeline until it stops running and returns a compact per-step
// result (status, claims, the skill's own result, provenance record).
export async function waitForPipeline(swarmId: string, projectPath: string, maxWallTimeMin = 60): Promise<unknown> {
  const deadline = Date.now() + maxWallTimeMin * 60_000 + 30_000;
  const q = `projectPath=${encodeURIComponent(projectPath)}`;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetch(`${SERVER_URL}/api/hydro-swarm/${swarmId}/status?${q}`, { headers: headers() });
    if (!res.ok) continue;
    const s = await res.json();
    if (s.status !== 'running') {
      const tasks = s.tasks || [];
      const brief = (t: any) => ({
        id: t.id, skill: t.skill, status: t.status, ...(t.cached ? { cached: true } : {}),
        ...(t.node?.name ? { node: t.node.name, ...(t.node.jobId ? { job: t.node.jobId } : {}) } : {}),
        ...(t.error ? { error: String(t.error).slice(0, 400) } : {}),
        ...(t.claims?.failed?.length ? { failed_checks: t.claims.failed } : {}),
        provenance_file: t.provenanceFile,
        result: compact(t.output, PIPELINE_TASK_CHARS),
      });
      // Large fan-outs: full detail for failures, one line per group otherwise.
      if (tasks.length > 15) {
        const groups: Record<string, { total: number; complete: number; cached: number }> = {};
        for (const t of tasks) {
          const g = String(t.id).split('__')[0] || String(t.id);
          const entry = (groups[g] ??= { total: 0, complete: 0, cached: 0 });
          entry.total += 1;
          if (t.status === 'complete') entry.complete += 1;
          if (t.cached) entry.cached += 1;
        }
        return {
          ok: s.status === 'complete' && s.failedTasks === 0, swarmId: s.swarmId, status: s.status,
          groups, failed: sameFailures(tasks.filter((t: any) => t.status !== 'complete'), brief),
          note: 'Per-task results are in the Study view and .hydroclaw/pipelines/; ask get_study for a specific step.',
        };
      }
      return { ok: s.status === 'complete' && s.failedTasks === 0, swarmId: s.swarmId, status: s.status, tasks: tasks.map(brief) };
    }
  }
  return { ok: false, swarmId, error: 'Timed out waiting for pipeline to finish; it is still visible in the Study view' };
}

// ── Planning ────────────────────────────────────────────────────────────────
async function api(method: 'GET' | 'POST' | 'PUT', route: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(`${SERVER_URL}/api/hydro-plan${route}`, {
    method,
    headers: headers(),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

export async function getEnvironment(refresh = false) {
  return (await api('GET', `/infra${refresh ? '?refresh=1' : ''}`)).data;
}

export async function findTools(query: string, projectPath?: string) {
  const q = `query=${encodeURIComponent(query)}${projectPath ? `&projectPath=${encodeURIComponent(projectPath)}` : ''}`;
  const [found, skills] = await Promise.all([api('GET', `/capabilities?${q}`), listSkills(projectPath)]);
  const byId = new Map(skills.map((x) => [x.id, x]));
  return (found.data.results || []).slice(0, 5).map((c: any) => ({
    capability: c.id,
    label: c.label,
    ...(c.options.length ? {} : { hole: true, next: 'No implementation yet: plan it anyway (it shows as a hole), then hydro retrieve_methods {capability} to induce one.' }),
    // Compact: every tool result stays in the agent's context for the rest of the turn.
    options: c.options.slice(0, 3).map((o: any) => {
      const base = { key: o.methodId || o.skill, kind: o.kind, runtime: o.runtime, availability: o.availability };
      // A library method's inputs, parameters and outputs come with it, so the agent sets its
      // params in plan_study and never opens the script to learn them.
      if (o.kind === 'package' && o.library) return { ...base, ...(o.validated ? { validated: true } : {}),
        script: 'library (tested; plan_study fills it in, write nothing; set its parameters as step params)', ...(o.usage ? { usage: o.usage } : {}) };
      if (o.kind === 'package') return { ...base, script: 'write one', packages: o.packages, ...(o.snippet ? { snippet: o.snippet } : {}) };
      const p = byId.get(o.skill)?.params || {};
      return { ...base, ...(o.validated ? { validated: true } : {}), params: { required: p.required || [], optional: (p.optional || []).filter((k: string) => k !== 'output_dir' && k !== 'display_units') },
        ...(o.fixedParams ? { fixed: o.fixedParams } : {}) };
    }),
  }));
}

// Capability ids grouped by domain/family (the graph is large); details come
// from find_tools or describe_capability. Validated skills are marked with *.
export async function capabilityCatalog(projectPath?: string) {
  const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
  const caps = await api('GET', `/capabilities${q}`);
  const groups: Record<string, string[]> = {};
  for (const c of caps.data.capabilities || []) {
    const key = `${c.domain || 'other'}/${c.family || c.stage || 'misc'}`;
    const mark = c.options?.[0]?.validated ? '*' : c.options?.length ? '' : ' (hole)';
    (groups[key] ??= []).push(`${c.id}${mark}`);
  }
  return Object.entries(groups).sort().map(([k, ids]) => `${k}: ${ids.join(', ')}`);
}

export async function describeCapability(capability?: string, projectPath?: string) {
  const q = new URLSearchParams();
  if (capability) q.set('capability', capability);
  if (projectPath) q.set('projectPath', projectPath);
  const r = await api('GET', `/graph?${q}`);
  return r.ok ? r.data : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

// Results the agent reads are kept short: every request of a turn resends
// them, and Antigravity saves a result over ~10 KB to a file the agent must
// read with another request. The study page reads the full API responses.

/** Recipes as "id: title", with the layer when not core; plan_study recipe_id shows a recipe's steps. */
export async function listRecipes(projectPath?: string) {
  const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
  const recipes = (await api('GET', `/recipes${q}`)).data.recipes || [];
  return recipes.map((x: any) => `${x.id}: ${x.title}${x.layer && x.layer !== 'core' ? ` (${x.layer})` : ''}`);
}

/** The study's next step (get_study's nextAction), so a call that changed the study needs no get_study after it. */
async function nextActionOf(projectPath: string, question?: string) {
  const r = await api('GET', `/study?projectPath=${encodeURIComponent(projectPath)}${question ? `&question=${encodeURIComponent(question)}` : ''}`);
  return r.ok ? r.data.nextAction : undefined;
}

export interface PlanStepInput {
  id: string;
  capability: string;
  params?: Record<string, unknown> | undefined;
  dependsOn?: string[] | undefined;
  purpose?: string | undefined;
  claims?: string[] | undefined;
  optional?: boolean | undefined;
}

type PlanGoal = { capability?: string | undefined; type?: string | undefined; variables?: string[] | undefined; space?: string | undefined; params?: Record<string, unknown> | undefined };

export async function planStudy(args: {
  projectPath: string;
  goal?: PlanGoal | undefined;
  goals?: PlanGoal[] | undefined;
  prefer?: string[] | undefined;
  avoid?: string[] | undefined;
  explore?: boolean | undefined;
  edits?: { add?: PlanStepInput[]; remove?: string[]; replace?: Record<string, Record<string, unknown>> } | undefined;
  recipeId?: string | undefined;
  steps?: PlanStepInput[] | undefined;
  overrides?: Record<string, string> | undefined;
  skip?: string[] | undefined;
  title?: string | undefined;
  question?: string | undefined;
}) {
  const r = await api('POST', '/plan', {
    projectPath: args.projectPath, goal: args.goal, goals: args.goals, prefer: args.prefer, avoid: args.avoid, explore: args.explore, edits: args.edits,
    recipeId: args.recipeId, steps: args.steps,
    overrides: args.overrides, skip: args.skip, title: args.title, question: args.question, compact: true,
  });
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  const plan = r.data.plan;
  const briefs = r.data.scriptBriefs || undefined;
  const some = <T,>(xs?: T[]) => (xs?.length ? xs : undefined);
  // Steps waiting on a script are listed in the briefs.
  const notReady = plan.steps.filter((s: any) => s.status !== 'ready' && !(briefs && s.status === 'needs_script')).slice(0, 12)
    .map((s: any) => ({ id: s.id, status: s.status, why: s.skipReason || s.missingScope?.join(', ') || s.dataAvailability?.detail }));
  return {
    ok: true,
    // The question's text, the waves and the longest chain are in the summary.
    question: plan.question?.id,
    status: plan.status,
    missingScope: some(plan.missingScope),
    waitingOn: some(plan.waitingOn),
    summary: r.data.summary,
    holes: some(plan.holes),
    budget: r.data.budget,
    notReady: some(notReady),
    // What each missing script receives and must write; write them all from this.
    scriptBriefs: briefs,
    planFile: r.data.planFile,
    nextAction: await nextActionOf(args.projectPath, plan.question?.id),
  };
}

export async function runPlan(projectPath: string, maxWallTimeMin?: number, fresh = false, question?: string,
  place: { node?: string; placement?: Record<string, string>; nodeOptions?: Record<string, unknown> } = {}) {
  // via: the Study page shows the run as started by the agent.
  const r = await api('POST', '/run', { projectPath, maxWallTimeMin, fresh, question, ...place, via: 'agent' });
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}`, summary: r.data.summary };
  const remote = !!(place.node || Object.keys(place.placement || {}).length);
  return waitForPipeline(r.data.swarmId, projectPath, maxWallTimeMin || (remote ? 1440 : 60));
}

/** Stations, gages and wells in an area, with their record lengths (default: the study's area). */
export async function findSites(o: { projectPath?: string; types?: string[]; bbox?: number[]; point?: number[]; radiusKm?: number; minYears?: number; limit?: number }) {
  const q = new URLSearchParams();
  if (o.projectPath) q.set('projectPath', o.projectPath);
  if (o.types?.length) q.set('types', o.types.join(','));
  if (o.bbox?.length) q.set('bbox', o.bbox.join(','));
  if (o.point?.length) q.set('point', o.point.join(','));
  if (o.radiusKm) q.set('radius_km', String(o.radiusKm));
  if (o.minYears) q.set('min_years', String(o.minYears));
  if (o.limit) q.set('limit', String(o.limit));
  const r = await api('GET', `/sites?${q}`);
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

/** Data that can serve the study: per variable, datasets with whether they cover its area and period. */
export async function findData(o: { projectPath?: string; variables?: string[]; query?: string; question?: string; includeUncovered?: boolean; limit?: number }) {
  const r = await api('POST', '/data/find', o);
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  // One line per dataset: what decides whether a plan can use it.
  const line = (d: any) => [
    `${d.id}: ${d.label}${d.provider ? ` (${d.provider})` : ''}`,
    [d.coverage?.resolution, d.coverage?.time].filter(Boolean).join(', ') || null,
    d.coversArea === false ? 'outside the study area' : null,
    d.coversPeriod === 'full' ? 'covers the period' : d.coversPeriod === 'partial' ? 'covers part of the period' : d.coversPeriod === 'none' ? 'outside the period' : null,
    d.note || null,
    d.modelOutput ? 'model output' : null,
    d.fetchable ? `fetch: ${d.fetch}` : 'no fetch skill yet',
    d.auth && d.auth !== 'none' ? `credentials ${d.credentials}` : null,
  ].filter(Boolean).join('; ');
  const own = (d: any) => `${d.id}: ${d.label} (registered, ${d.path})`;
  return {
    ok: true, place: r.data.place, period: r.data.period,
    results: (r.data.results || []).map((x: any) => ({
      ...(x.query ? { query: x.query } : { variable: x.variable }),
      ...(x.error ? { error: x.error } : {}),
      ...(x.registered?.length ? { registered: x.registered.map(own) } : {}),
      ...(x.datasets ? { datasets: x.datasets.map(line) } : {}),
      ...(x.leftOut ? { leftOut: x.leftOut } : {}),
    })),
    next: r.data.next,
  };
}

/** Compute nodes (Settings → Compute) that plan steps can run on. */
export async function listComputeNodes() {
  const r = await api('GET', '/compute-nodes');
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

// ── Scope, decisions, method scripts, study ─────────────────────────────────
export async function setScope(projectPath: string, patch: Record<string, unknown>) {
  const r = await api('PUT', '/scope', { projectPath, ...patch, compact: true });
  return r.ok ? { ok: true, ...r.data, nextAction: await nextActionOf(projectPath) } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

/** Write one manuscript section (data, methods, results, or the author's sections when asked); it then waits
 * for the user's approval. Returns numbers no run record explains and the section's length against its target. */
export async function writeSection(projectPath: string, id: string, text: string) {
  const r = await api('PUT', '/manuscript/section', { projectPath, id, text });
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  const sections = r.data.sections || [];
  const s = sections.find((x: { id: string }) => x.id === id);
  const total = sections.reduce((n: number, x: { words?: number }) => n + (x.words || 0), 0);
  const style = (s?.style || []) as { rule: string; excerpt: string; fix: string }[];
  return {
    ok: true, section: id, approved: !!s?.approved, numbersNotInRecords: s?.unchecked || [],
    // other sections written against facts that have changed since (re-assembly after new results)
    ...(sections.some((x: { stale?: boolean }) => x.stale) ? { staleSections: sections.filter((x: { stale?: boolean }) => x.stale).map((x: { id: string }) => x.id) } : {}),
    words: s?.words ?? null, targetWords: s?.targetWords ?? null, paperWords: total, paperTarget: r.data.targetWords ?? null,
    // House-style issues (skills/hydro-paper-writing/references/writing-rules.md): fix every one, save again,
    // and stop only when the list is empty or each remaining item is a deliberate exception you name.
    styleIssues: style.slice(0, 25).map((x) => `${x.rule} ${x.excerpt} → ${x.fix}`),
    ...(style.length ? { styleNote: `${style.length} style issue(s): rewrite those sentences and save again before reporting.` } : {}),
  };
}

export async function recordDecision(projectPath: string, what: string, why?: string, step?: string, question?: string) {
  const r = await api('POST', '/decision', { projectPath, what, why, step, question });
  return r.ok ? { ok: true, decision: r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

const RUNNERS: Record<string, string> = { python: 'hydro-run-python', r: 'hydro-run-r', node: 'hydro-run-node' };

export async function runMethod(args: {
  projectPath: string; runtime: string; script: string; name?: string | undefined; inputs?: Record<string, unknown> | undefined;
  packages?: string[] | undefined; imports?: string[] | undefined; methodId?: string | undefined;
}) {
  const skill = RUNNERS[args.runtime];
  if (!skill) return { ok: false, skill: args.runtime, error: `runtime must be one of ${Object.keys(RUNNERS).join(', ')}` };
  const payload: Record<string, unknown> = {
    script: args.script, name: args.name || args.methodId || 'method', inputs: args.inputs || {},
    ...(args.packages ? { packages: args.packages } : {}), ...(args.imports ? { imports: args.imports } : {}),
    ...(args.methodId ? { method_id: args.methodId } : {}),
  };
  return runSkill(skill, payload, args.projectPath);
}

/** Add a question to the study (no id) or change one (id); the new or changed one becomes active. */
export async function setQuestion(projectPath: string, args: { id?: string | undefined; text?: string | undefined; places?: string[] | undefined; period?: { start?: string | undefined; end?: string | undefined } | undefined; variables?: string[] | undefined }) {
  const { id, ...patch } = args;
  const r = id
    ? await api('PUT', `/questions/${encodeURIComponent(id)}`, { projectPath, ...patch, active: true })
    : await api('POST', '/questions', { projectPath, ...patch });
  return r.ok ? { ok: true, question: r.data.question, questions: r.data.questions.map((q: any) => `${q.id}: ${q.text}`) } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

// A failed step as an agent needs it to fix the step: its method, params (scripts left out, long
// values cut), the end of the error, and the columns of the CSV files it read.
function failedStep(projectPath: string, t: any, plan: any) {
  const step = (plan?.steps || []).find((x: any) => x.id === t.id) || {};
  const params: Record<string, unknown> = {};
  const inputs: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(step.params || {})) {
    if (k === 'script' || k === 'packages' || k === 'imports') continue;
    const text = typeof v === 'string' ? v : JSON.stringify(v);
    params[k] = text.length > 160 ? `${text.slice(0, 160)}…` : v;
  }
  for (const [k, v] of Object.entries(t.params || step.params || {})) {
    if (typeof v !== 'string' || !/\.csv$/i.test(v)) continue;
    try {
      const fd = fs.openSync(path.isAbsolute(v) ? v : path.join(projectPath, v), 'r');
      const buf = Buffer.alloc(2048);
      const n = fs.readSync(fd, buf, 0, 2048, 0);
      fs.closeSync(fd);
      inputs[k] = (buf.toString('utf8', 0, n).split(/\r?\n/)[0] ?? '').split(',').slice(0, 30);
    } catch { /* not written yet */ }
  }
  const err = String(t.error || '');
  const lines = err.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines[0] || '';
  const tail = lines.length > 1 ? lines[lines.length - 1] : '';
  return {
    step: t.id, ...(step.capability ? { capability: step.capability } : {}),
    ...(step.skill || step.params?.method_id ? { method: step.params?.method_id || step.skill } : {}),
    error: (tail && tail !== head ? `${head.slice(0, 300)} … ${tail.slice(0, 200)}` : head.slice(0, 400)),
    params, ...(Object.keys(inputs).length ? { input_columns: inputs } : {}),
  };
}

// The parts of facts.md a manuscript section draws on (## headings), optionally one question's
// results. Every section gets the Study part (title, units, period, length targets); the author's
// sections (abstract, introduction, discussion, conclusions) get the whole sheet.
const FACT_PARTS: Record<string, string[]> = {
  data: ['Study', 'Questions', 'Places', 'Datasets', 'Data citations', 'Supplementary material', 'References available'],
  methods: ['Study', 'Questions', 'Datasets', 'Methods', 'Analysis decisions', 'Software', 'Supplementary material', 'References available'],
  results: ['Study', 'Questions', 'Results', 'Supplementary material'],
};
export function getFacts(projectPath: string, section: string, question?: string) {
  const file = path.join(projectPath, 'Reporting', 'paper', 'facts.md');
  if (!fs.existsSync(file)) return { ok: false, error: 'Reporting/paper/facts.md does not exist yet: assemble the manuscript first (hydro run_hydro_skill {skill_id: "hydro-assemble-manuscript"})' };
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const parts = text.split(/\n(?=## )/);
  const want = FACT_PARTS[section];
  let kept = want ? parts.filter((p) => want.some((w) => p.startsWith(`## ${w}\n`) || p === `## ${w}`)) : parts;
  if (question && section === 'results') {
    const q = question.toLowerCase();
    kept = kept.map((p) => (p.startsWith('## Results')
      ? p.split(/\n(?=### )/).filter((b, i) => i === 0 || b.toLowerCase().startsWith(`### ${q}:`)).join('\n')
      : p));
  }
  return { ok: true, section, ...(question ? { question } : {}), facts: kept.join('\n'), note: 'Numbers come only from these facts. Cite with the keys given (APA 7 in the paper).' };
}

export async function getStudy(projectPath: string, question?: string) {
  const r = await api('GET', `/study?projectPath=${encodeURIComponent(projectPath)}${question ? `&question=${encodeURIComponent(question)}` : ''}`);
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  const s = r.data;
  return {
    ok: true,
    workflow: s.workflow,
    // A study is one paper; each question has its own plan and runs. Details below are for `question`.
    questions: (s.questions || []).map((q: any) => ({
      id: q.id, text: q.text, ...(q.places ? { places: q.places } : {}), ...(q.period ? { period: q.period } : {}),
      plan: q.plan ? `${q.plan.status}${q.plan.waitingOn?.length ? `, waits for ${q.plan.waitingOn.join(', ')}` : ''}` : 'none', run: q.run?.status || 'none',
    })),
    question: s.selectedQuestion,
    scope: s.scope,
    plan: s.plan ? { status: s.plan.status, title: s.plan.title } : null,
    latestRun: s.latestRun ? {
      swarmId: s.latestRun.swarmId, status: s.latestRun.status,
      counts: s.latestRun.tasks.reduce((c: any, t: any) => ({ ...c, [t.status]: (c[t.status] || 0) + 1 }), {}),
      failed: s.latestRun.tasks.filter((t: any) => t.status === 'failed').slice(0, 5).map((t: any) => failedStep(projectPath, t, s.plan)),
      ...(s.latestRun.tasks.some((t: any) => t.status === 'failed') ? { fix: 'Change a step with plan_study {question, edits: {replace: {<step>: {params: {...}}}}} (params merge; null removes one), then stop; the user re-runs.' } : {}),
      keyResults: s.latestRun.tasks.filter((t: any) => t.keyResults?.length).slice(0, 8).map((t: any) => ({ step: t.id, results: t.keyResults })),
    } : null,
    recentRuns: s.runs.slice(0, 8).map((r: any) => ({ record: r.record, skill: r.methodId || r.skill, ok: r.ok })),
    decisions: s.decisions.slice(-10),
    figures: s.figures.slice(0, 20).map((f: any) => f.path),
    manuscript: s.manuscript ? { files: s.manuscript.files, openSlots: s.manuscript.openSlots, ...(s.manuscript.staleSlots?.length ? { staleSlots: s.manuscript.staleSlots } : {}) } : null,
    nextAction: s.nextAction,
    // manuscript | report | partial, and how many gaps (check_readiness lists them with their fixes)
    readiness: s.readiness ? { level: s.readiness.level, gaps: (s.readiness.questions || []).reduce((k: number, q: any) => k + (q.gaps?.length || 0), 0) } : null,
    holes: s.plan?.holes || [],
    datasets: s.datasets,
    inducedSkills: s.inducedSkills,
    // Spending against what the plans estimate; near it a turn pauses for the user's go-ahead (no fixed budget).
    usage: s.usage ? {
      total: s.usage.total, expected: s.usage.budget?.estimate ?? null, pausesAt: s.usage.budget?.limit ?? null, hardCap: s.usage.budget?.hardCap ?? null,
      ...(s.usage.paused ? { paused: 'at the expected cost: the user continues it by sending a message' } : {}),
      byStage: Object.fromEntries(Object.entries(s.usage.byStage).filter(([, v]: [string, any]) => v.weighted > 0).map(([k, v]: [string, any]) => [k, v.weighted])),
    } : null,
  };
}


/** Whether the analysis supports a manuscript, a technical report, or is partial, with each gap and its fix. */
export async function checkReadiness(projectPath: string) {
  const r = await api('GET', `/readiness?projectPath=${encodeURIComponent(projectPath)}`);
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

// ── Data, induction, references, recipes, budget ────────────────────────────
const result = (r: { ok: boolean; status: number; data: any }) => (r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` });

export async function registerDataset(projectPath: string, d: Record<string, unknown>) {
  return result(await api('POST', '/datasets', { projectPath, ...d }));
}

export async function listDatasets(projectPath: string) {
  return result(await api('GET', `/datasets?projectPath=${encodeURIComponent(projectPath)}`));
}

export async function notifyUser(projectPath: string, message: string, files: string[] = []) {
  const r = await fetch(`${SERVER_URL}/api/bridge/notify`, { method: 'POST', headers: headers(), body: JSON.stringify({ projectPath, message, files }) });
  return r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
}

export async function proposeCapability(projectPath: string, proposal: Record<string, unknown>) {
  return (await api('POST', '/graph/propose', { projectPath, ...proposal })).data;
}

export async function registerSource(projectPath: string, src: Record<string, unknown>) {
  return result(await api('POST', '/sources', { projectPath, ...src }));
}

export async function inspectSource(id: string, opts: { module?: string | undefined; query?: string | undefined; page?: number | undefined }) {
  const q = new URLSearchParams();
  if (opts.module) q.set('module', opts.module);
  if (opts.query) q.set('query', opts.query);
  if (opts.page) q.set('page', String(opts.page));
  return result(await api('GET', `/sources/${encodeURIComponent(id)}?${q}`));
}

export async function retrieveMethods(projectPath: string | undefined, o: { capability?: string | undefined; method?: string | undefined; query?: string | undefined; sources?: string[] | undefined; k?: number | undefined; catalog?: boolean | undefined }) {
  const q = new URLSearchParams();
  if (projectPath) q.set('projectPath', projectPath);
  if (o.capability) q.set('capability', o.capability);
  if (o.method) q.set('method', o.method);
  if (o.query) q.set('query', o.query);
  if (o.sources?.length) q.set('sources', o.sources.join(','));
  if (o.k) q.set('k', String(o.k));
  if (o.catalog === false) q.set('catalog', '0');
  return result(await api('GET', `/retrieve?${q}`));
}

export async function findApps(o: { query?: string | undefined; slug?: string | undefined; type?: string | undefined }) {
  if (o.slug) return result(await api('GET', `/apps/${encodeURIComponent(o.slug)}`));
  const q = new URLSearchParams({ query: o.query || '' });
  if (o.type) q.set('type', o.type);
  return result(await api('GET', `/apps?${q}`));
}

export async function registerSkills(projectPath: string, sourceId: string, skills: unknown[]) {
  const r = result(await api('POST', '/skills/register', { projectPath, sourceId, skills }));
  forgetSkills();
  return r;
}

export async function validateSkill(projectPath: string, skillId: string, params: Record<string, unknown>, expect: unknown[]) {
  const r = result(await api('POST', '/skills/validate', { projectPath, skillId, params, expect }));
  forgetSkills();
  return r;
}

export async function promoteSkill(projectPath: string, skillId: string, force = false) {
  const r = result(await api('POST', '/skills/promote', { projectPath, skillId, force }));
  forgetSkills();
  return r;
}

export async function setReferences(projectPath: string, references: unknown[]) {
  const r = result(await api('PUT', '/references', { projectPath, references }));
  return r.ok ? { ok: true, count: (r as any).references.length } : r;
}

export async function saveRecipe(projectPath: string, args: Record<string, unknown>) {
  return result(await api('POST', '/recipes/save', { projectPath, ...args }));
}

export async function setBudget(projectPath: string, budget: Record<string, unknown>) {
  return result(await api('PUT', '/budget', { projectPath, ...budget }));
}

export async function traceOutput(projectPath: string, file: string) {
  const r = await api('GET', `/prov?projectPath=${encodeURIComponent(projectPath)}&file=${encodeURIComponent(file)}`);
  return r.ok ? r.data : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}
