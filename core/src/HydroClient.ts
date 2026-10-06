import * as fs from 'fs';
import * as path from 'path';

// Direct client for the HydroClaw server's compute executors. The calling
// agent picks the skill and params itself; there is no nested model call
// here (the old execute_hydro_task path spun up a second full agent session
// per step just to classify intent, ~20-30K tokens each).

const SERVER_URL = process.env.HYDROCLAW_SERVER_URL || 'http://localhost:3001';
const INTERNAL_TOKEN = process.env.HYDROCLAW_INTERNAL_TOKEN || '';
// Tool output is paid for on every later turn of the conversation, so results
// come back as compact summaries that point to the full run record on disk.
const RESULT_CHARS = 1800;
const PIPELINE_TASK_CHARS = 500;
const STDERR_TAIL_CHARS = 800;

function headers(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(INTERNAL_TOKEN ? { Authorization: `Bearer ${INTERNAL_TOKEN}` } : {}),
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
          groups, failed: tasks.filter((t: any) => t.status !== 'complete').slice(0, 10).map(brief),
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
    options: c.options.slice(0, 3).map((o: any) => ({
      key: o.methodId || o.skill, kind: o.kind, runtime: o.runtime, method: o.method,
      validated: o.validated, status: o.status, availability: o.availability,
      ...(o.kind === 'package' ? { packages: o.packages, citation: o.citation, snippet: o.snippet } : { params: byId.get(o.skill)?.params }),
    })),
  }));
}

// One line per capability; parameters and snippets come from find_tools when needed.
export async function capabilityCatalog(projectPath?: string) {
  const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
  const caps = await api('GET', `/capabilities${q}`);
  return (caps.data.capabilities || [])
    .filter((c: any) => c.options.length)
    .map((c: any) => {
      const top = c.options[0];
      return `${c.id} — ${c.label}: ${top.methodId || top.skill} (${top.runtime}${top.validated ? ', validated' : ''})${c.options.length > 1 ? ` +${c.options.length - 1} alternative${c.options.length > 2 ? 's' : ''}` : ''}`;
    });
}

export async function listRecipes(projectPath?: string) {
  const q = projectPath ? `?projectPath=${encodeURIComponent(projectPath)}` : '';
  return (await api('GET', `/recipes${q}`)).data.recipes || [];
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

export async function planStudy(args: {
  projectPath: string;
  recipeId?: string | undefined;
  steps?: PlanStepInput[] | undefined;
  overrides?: Record<string, string> | undefined;
  skip?: string[] | undefined;
  title?: string | undefined;
}) {
  const r = await api('POST', '/plan', {
    projectPath: args.projectPath, recipeId: args.recipeId, steps: args.steps,
    overrides: args.overrides, skip: args.skip, title: args.title,
  });
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  const plan = r.data.plan;
  return {
    ok: true,
    status: plan.status,
    missingScope: plan.missingScope,
    summary: r.data.summary,
    holes: plan.holes || [],
    budget: r.data.budget,
    notReady: plan.steps.filter((s: any) => s.status !== 'ready').slice(0, 12).map((s: any) => ({ id: s.id, status: s.status, why: s.skipReason || s.missingScope?.join(', ') || s.dataAvailability?.detail })),
    planFile: '.hydroclaw/plan.json',
  };
}

export async function runPlan(projectPath: string, maxWallTimeMin = 60, fresh = false) {
  const r = await api('POST', '/run', { projectPath, maxWallTimeMin, fresh });
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}`, summary: r.data.summary };
  return waitForPipeline(r.data.swarmId, projectPath, maxWallTimeMin);
}

// ── Scope, decisions, method scripts, study ─────────────────────────────────
export async function setScope(projectPath: string, patch: Record<string, unknown>) {
  const r = await api('PUT', '/scope', { projectPath, ...patch });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` };
}

export async function recordDecision(projectPath: string, what: string, why?: string, step?: string) {
  const r = await api('POST', '/decision', { projectPath, what, why, step });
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

export async function getStudy(projectPath: string) {
  const r = await api('GET', `/study?projectPath=${encodeURIComponent(projectPath)}`);
  if (!r.ok) return { ok: false, error: r.data.error || `HTTP ${r.status}` };
  const s = r.data;
  return {
    ok: true,
    workflow: s.workflow,
    scope: s.scope,
    plan: s.plan ? { status: s.plan.status, title: s.plan.title } : null,
    latestRun: s.latestRun ? {
      swarmId: s.latestRun.swarmId, status: s.latestRun.status,
      counts: s.latestRun.tasks.reduce((c: any, t: any) => ({ ...c, [t.status]: (c[t.status] || 0) + 1 }), {}),
      failed: s.latestRun.tasks.filter((t: any) => t.status === 'failed').slice(0, 5).map((t: any) => `${t.id}: ${String(t.error || '').slice(0, 200)}`),
      keyResults: s.latestRun.tasks.filter((t: any) => t.keyResults?.length).slice(0, 8).map((t: any) => ({ step: t.id, results: t.keyResults })),
    } : null,
    recentRuns: s.runs.slice(0, 8).map((r: any) => ({ record: r.record, skill: r.methodId || r.skill, ok: r.ok })),
    decisions: s.decisions.slice(-10),
    figures: s.figures.slice(0, 20).map((f: any) => f.path),
    manuscript: s.manuscript ? { files: s.manuscript.files, openSlots: s.manuscript.openSlots } : null,
    nextAction: s.nextAction,
    holes: s.plan?.holes || [],
    datasets: s.datasets,
    inducedSkills: s.inducedSkills,
    usage: s.usage ? { total: s.usage.total, remaining: s.usage.remaining, byStage: Object.fromEntries(Object.entries(s.usage.byStage).map(([k, v]: [string, any]) => [k, `${v.weighted}/${v.budget ?? '-'}`])) } : null,
  };
}


// ── Data, induction, references, recipes, budget ────────────────────────────
const result = (r: { ok: boolean; status: number; data: any }) => (r.ok ? { ok: true, ...r.data } : { ok: false, error: r.data.error || `HTTP ${r.status}` });

export async function registerDataset(projectPath: string, d: Record<string, unknown>) {
  return result(await api('POST', '/datasets', { projectPath, ...d }));
}

export async function listDatasets(projectPath: string) {
  return result(await api('GET', `/datasets?projectPath=${encodeURIComponent(projectPath)}`));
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
