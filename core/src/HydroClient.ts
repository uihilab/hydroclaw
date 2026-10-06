import * as fs from 'fs';
import * as path from 'path';

// Direct client for the HydroClaw server's compute executors. The calling
// agent picks the skill and params itself; there is no nested model call
// here (the old execute_hydro_task path spun up a second full agent session
// per step just to classify intent, ~20-30K tokens each).

const SERVER_URL = process.env.HYDROCLAW_SERVER_URL || 'http://localhost:3001';
const INTERNAL_TOKEN = process.env.HYDROCLAW_INTERNAL_TOKEN || '';
const MAX_RESULT_CHARS = 6000;
const STDERR_TAIL_CHARS = 1500;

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
let _registry: SkillSummary[] | null = null;

export async function listSkills(): Promise<SkillSummary[]> {
  if (_registry) return _registry;
  const res = await fetch(`${SERVER_URL}/api/hydro-fetch/skills`, { headers: headers() });
  if (!res.ok) throw new Error(`Failed to list compute skills: HTTP ${res.status}`);
  const data = await res.json();
  _registry = data.skills || [];
  return _registry!;
}

// ── Single skill ────────────────────────────────────────────────────────────
function truncate(value: unknown): unknown {
  const s = JSON.stringify(value);
  if (s === undefined || s.length <= MAX_RESULT_CHARS) return value;
  return { truncated: true, preview: s.slice(0, MAX_RESULT_CHARS) };
}

export async function runSkill(skillId: string, params: Record<string, unknown>, projectPath: string): Promise<RunResult> {
  const registry = await listSkills();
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
  const out: RunResult = { ok, skill: skillId, result: truncate(skillFinal), provenance_file: provenance };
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
  const registry = await listSkills();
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
      return {
        ok: s.status === 'complete' && s.failedTasks === 0,
        swarmId: s.swarmId,
        status: s.status,
        tasks: (s.tasks || []).map((t: any) => ({
          id: t.id,
          skill: t.skill,
          runtime: t.runtime,
          status: t.status,
          error: t.error,
          claims: t.claims,
          provenance_file: t.provenanceFile,
          result: truncate(t.output),
        })),
      };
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

export async function findTools(query: string) {
  return (await api('GET', `/capabilities?query=${encodeURIComponent(query)}`)).data;
}

export async function capabilityCatalog() {
  const [caps, skills] = await Promise.all([api('GET', '/capabilities'), listSkills()]);
  const byId = new Map(skills.map((s) => [s.id, s]));
  return (caps.data.capabilities || [])
    .filter((c: any) => c.options.length)
    .map((c: any) => ({
      capability: c.id,
      label: c.label,
      options: c.options.slice(0, 4).map((o: any) => ({
        skill: o.skill,
        runtime: o.runtime,
        method: o.method,
        validated: o.validated,
        availability: o.availability,
        params: byId.get(o.skill)?.params,
      })),
    }));
}

export async function listRecipes() {
  return (await api('GET', '/recipes')).data.recipes || [];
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
    steps: plan.steps.map((s: any) => ({
      id: s.id, status: s.status, capability: s.capability, tool: s.chosen?.skill, runtime: s.chosen?.runtime,
      alternatives: s.alternatives.map((a: any) => a.skill), params: s.params, dataAvailability: s.dataAvailability,
    })),
    planFile: '.hydroclaw/plan.json',
  };
}

export async function runPlan(projectPath: string, maxWallTimeMin = 60) {
  const r = await api('POST', '/run', { projectPath, maxWallTimeMin });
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
    plan: s.plan ? { status: s.plan.status, title: s.plan.title, summary: s.plan.summary } : null,
    pipelines: s.pipelines.slice(0, 5).map((p: any) => ({ swarmId: p.swarmId, status: p.status, startedAt: p.startedAt,
      tasks: p.tasks.map((t: any) => `${t.id}: ${t.status}${t.error ? ` (${t.error.slice(0, 200)})` : ''}`) })),
    runs: s.runs.slice(0, 30).map((r: any) => ({ record: r.record, skill: r.methodId || r.skill, runtime: r.runtime, ok: r.ok, outputs: r.outputs })),
    decisions: s.decisions,
    figures: s.figures.map((f: any) => f.path),
    manuscript: s.manuscript,
  };
}
