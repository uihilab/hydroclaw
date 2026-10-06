/**
 * server/utils/planner.js
 * ───────────────────────
 * Turns a recipe (compute/recipes/<id>.json: a DAG of capability steps) into
 * a concrete, reviewable plan for one project:
 *   - scope values ({scope.site}, {scope.period.start}, ...) are filled from
 *     the project's workflow_brief.json; anything missing is listed so the
 *     agent/UI can ask the user for exactly that;
 *   - each step gets the top-ranked implementation for its capability plus
 *     up to three alternatives (server/utils/capabilities.js), or the one
 *     the user picked via overrides;
 *   - data availability is probed for fetch steps whose skill supports a
 *     check_only run;
 *   - {steps.<id>.<field>} references are kept for the executor to bind.
 * The plan is written to <project>/.hydroclaw/plan.json and can be launched
 * as a pipeline with toPipelineTasks().
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { capabilityIndex } from './capabilities.js';
import { loadSkillManifest, prepareSkill, buildSkillEnv, buildSpawnArgs } from './skillRunner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECIPES_DIR = path.join(__dirname, '..', '..', 'compute', 'recipes');
const ALTERNATIVES = 3;

export async function listRecipes() {
  const files = await fs.readdir(RECIPES_DIR).catch(() => []);
  const out = [];
  for (const f of files.filter((n) => n.endsWith('.json'))) {
    try {
      const r = JSON.parse(await fs.readFile(path.join(RECIPES_DIR, f), 'utf8'));
      out.push({ id: r.id, title: r.title, question: r.question, scope: r.scope, steps: r.steps.length, workflows: r.workflows || [] });
    } catch (err) {
      console.error(`[planner] Bad recipe ${f}:`, err.message);
    }
  }
  return out;
}

export async function loadRecipe(id) {
  if (!/^[a-z0-9-]+$/.test(id || '')) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(RECIPES_DIR, `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

// ── Scope ─────────────────────────────────────────────────────────────────────
/**
 * Normalized scope from workflow_brief.json. Accepts the current schema
 * (scope.studyArea / scope.period) and the older top-level `spatial` bbox.
 */
export async function readScope(projectPath) {
  let brief = {};
  try {
    brief = JSON.parse(await fs.readFile(path.join(projectPath, 'workflow_brief.json'), 'utf8'));
  } catch {}
  const s = brief.scope || {};
  const area = s.studyArea || {};
  const legacy = brief.spatial;
  const bbox = area.bbox || (legacy && legacy.lat_min != null
    ? { west: legacy.lon_min, south: legacy.lat_min, east: legacy.lon_max, north: legacy.lat_max }
    : null);
  const centroid = bbox ? { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 } : {};
  return {
    confirmed: !!(brief.scopeConfirmed || s.confirmed),
    name: area.name || null,
    type: area.type || (bbox ? 'bbox' : null),
    site: area.site || null,
    lat: area.lat ?? centroid.lat ?? null,
    lon: area.lon ?? centroid.lon ?? null,
    bbox,
    areaKm2: area.areaKm2 ?? null,
    period: { start: s.period?.start || null, end: s.period?.end || null },
    variables: s.variables || [],
  };
}

function lookup(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Fill {scope.x} references; returns { value, missing }. Step refs are left
 * alone. A trailing "?" ({scope.period.start?}) marks a reference optional:
 * when unset, the parameter is omitted so the skill's own default applies.
 */
function bindScope(value, scope) {
  const missing = new Set();
  const OMIT = Symbol('omit');
  const bind = (v) => {
    if (typeof v === 'string') {
      const whole = v.match(/^\{scope\.([A-Za-z0-9_.]+)(\?)?\}$/);
      if (whole) {
        const got = lookup(scope, whole[1]);
        if (got == null) {
          if (whole[2]) return OMIT;
          missing.add(`scope.${whole[1]}`);
          return v;
        }
        return got;
      }
      return v.replace(/\{scope\.([A-Za-z0-9_.]+)(\?)?\}/g, (m, k, opt) => {
        const got = lookup(scope, k);
        if (got == null) { if (!opt) missing.add(`scope.${k}`); return opt ? '' : m; }
        return String(got);
      });
    }
    if (Array.isArray(v)) return v.map(bind).filter((x) => x !== OMIT);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x)]).filter(([, x]) => x !== OMIT));
    }
    return v;
  };
  return { value: bind(value), missing: [...missing] };
}

// ── Data availability ────────────────────────────────────────────────────────
// A fetch skill that supports check_only reports coverage without downloading.
async function probeAvailability(skillId, params, projectPath) {
  const manifest = await loadSkillManifest(skillId);
  if (!manifest?.supportsCheckOnly) return null;
  const prep = await prepareSkill(manifest, params);
  if (!prep.ok) return { status: 'unknown', detail: prep.error };
  const payload = { ...params, check_only: true };
  return new Promise((resolve) => {
    const proc = spawn(prep.bin, buildSpawnArgs(manifest, payload), {
      cwd: projectPath || manifest._dir, env: buildSkillEnv(payload, projectPath, manifest.runtime),
    });
    let out = '';
    proc.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { proc.kill(); resolve({ status: 'unknown', detail: 'availability check timed out' }); }, 30000);
    proc.on('close', () => {
      clearTimeout(timer);
      const last = out.trim().split(/\r?\n/).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((x) => x && (x.type === 'complete' || x.type === 'error'));
      if (!last) return resolve({ status: 'unknown', detail: 'no result from availability check' });
      if (last.type === 'error') return resolve({ status: 'unavailable', detail: last.message });
      resolve({ status: last.availability?.status || 'available', detail: last.availability?.detail || null, coverage: last.availability || null });
    });
    proc.on('error', (e) => { clearTimeout(timer); resolve({ status: 'unknown', detail: e.message }); });
  });
}

// ── Plan building ─────────────────────────────────────────────────────────────
const optionKey = (o) => o.methodId || o.skill;

function option(o) {
  return {
    kind: o.kind, key: optionKey(o), skill: o.skill, methodId: o.methodId || null, runtime: o.runtime,
    method: o.method, function: o.function || null, packages: o.packages || [], citation: o.citation || null,
    snippet: o.snippet || null, docs: o.docs || null, availability: o.availability,
    validated: o.validated, established: !!o.established, validation: o.validation, references: o.references,
    estimatedSeconds: o.estimatedSeconds, reasons: o.reasons,
  };
}

/**
 * Build (and save) a plan.
 * @param {object} args
 * @param {string} args.projectPath
 * @param {string} [args.recipeId]  recipe id, or pass `steps` for an ad-hoc plan
 * @param {Array}  [args.steps]     [{id, capability, params, dependsOn, purpose, claims, optional}]
 * @param {object} [args.overrides] { stepId: skillId | methodId | {method, script, packages?} }
 *   A package method (compute/methods/catalog.json) needs the agent's script
 *   to become runnable; without one the step is 'needs_script'.
 * @param {string[]} [args.skip]    optional step ids to leave out
 * @param {boolean} [args.checkData=true]
 */
export async function buildPlan({ projectPath, recipeId, steps, overrides = {}, skip = [], checkData = true, title }) {
  const recipe = recipeId ? await loadRecipe(recipeId) : null;
  if (recipeId && !recipe) throw new Error(`Unknown recipe '${recipeId}'`);
  const recipeSteps = (recipe?.steps || steps || []).filter((s) => !skip.includes(s.id));
  if (!recipeSteps.length) throw new Error('A plan needs a recipe id or at least one step');

  const scope = await readScope(projectPath);
  const { index, infra } = await capabilityIndex();
  const missingScope = new Set();
  const warnings = [];
  const planSteps = [];

  for (const step of recipeSteps) {
    const cap = index[step.capability];
    const options = cap?.options || [];
    let chosen = null;
    const ov = overrides[step.id];
    const ovKey = typeof ov === 'string' ? ov : ov?.method;
    if (ovKey) {
      chosen = options.find((o) => optionKey(o) === ovKey) || null;
      if (!chosen) warnings.push(`${step.id}: '${ovKey}' does not implement ${step.capability}; using the top-ranked option`);
    }
    chosen ||= options.find((o) => o.availability !== 'unavailable') || null;
    const script = chosen?.kind === 'package' && typeof ov === 'object' ? ov.script : null;

    const manifest = chosen?.kind === 'skill' ? await loadSkillManifest(chosen.skill) : null;
    const fixed = manifest?.capabilityParams?.[step.capability] || {};
    const bound = bindScope({ ...fixed, ...(step.params || {}) }, scope);
    if (!step.optional) bound.missing.forEach((m) => missingScope.add(m));
    // A package method runs through its runtime's runner: the step params
    // become the script's inputs().
    const params = chosen?.kind === 'package'
      ? { name: step.id, method_id: chosen.methodId, packages: (typeof ov === 'object' && ov.packages) || chosen.packages,
          ...(chosen.imports ? { imports: chosen.imports } : {}), script, inputs: bound.value }
      : bound.value;

    planSteps.push({
      id: step.id,
      capability: step.capability,
      label: cap?.label || step.capability,
      purpose: step.purpose || null,
      optional: !!step.optional,
      dependsOn: step.dependsOn || [],
      params,
      missingScope: bound.missing,
      claims: step.claims || [],
      paperSection: step.paperSection || null,
      chosen: chosen ? option(chosen) : null,
      alternatives: options.filter((o) => optionKey(o) !== (chosen && optionKey(chosen))).slice(0, ALTERNATIVES).map(option),
      status: !chosen ? (options.length ? 'no_runnable_option' : 'no_tool')
        : bound.missing.length ? 'needs_scope'
        : chosen.kind === 'package' && !script ? 'needs_script'
        : 'ready',
    });
  }

  // Optional steps that can't run are dropped (with a note) so the rest can proceed;
  // anything depending on a dropped step goes too.
  const dropped = new Set(planSteps.filter((s) => s.optional && s.status !== 'ready').map((s) => s.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of planSteps) {
      if (!dropped.has(s.id) && s.dependsOn.some((d) => dropped.has(d))) { dropped.add(s.id); grew = true; }
    }
  }
  for (const id of dropped) {
    const s = planSteps.find((x) => x.id === id);
    s.skipReason = s.status === 'no_tool' ? `no tool or catalog package implements ${s.capability} yet`
      : s.status === 'needs_script' ? `uses ${s.chosen.methodId}; supply its script to include it`
      : s.status === 'needs_scope' ? `needs ${s.missingScope.join(', ')}`
      : s.status === 'no_runnable_option' ? 'its runtime is not installed'
      : 'depends on a step that was left out';
    warnings.push(`Optional step '${id}' left out: ${s.skipReason}`);
    s.status = 'skipped';
  }

  const active = planSteps.filter((s) => s.status !== 'skipped');
  if (checkData && missingScope.size === 0) {
    for (const s of active.filter((x) => x.capability.startsWith('fetch.') && x.chosen?.kind === 'skill')) {
      s.dataAvailability = await probeAvailability(s.chosen.skill, s.params, projectPath);
      if (s.dataAvailability?.status === 'unavailable') s.status = 'data_unavailable';
    }
  }

  const blocked = active.filter((s) => !['ready'].includes(s.status));
  const status = missingScope.size ? 'needs_scope' : blocked.length ? 'blocked' : 'ready';
  const plan = {
    version: 1,
    recipe: recipe ? { id: recipe.id, title: recipe.title, question: recipe.question } : null,
    title: title || recipe?.title || 'Custom analysis',
    createdAt: new Date().toISOString(),
    status,
    scope,
    missingScope: [...missingScope],
    environment: {
      python: infra.runtimes.python.version, r: infra.runtimes.r.version, node: infra.runtimes.node.version,
      quarto: infra.tools.quarto.available ? infra.tools.quarto.version : null,
    },
    steps: planSteps,
    estimatedSeconds: active.reduce((t, s) => t + (s.chosen?.estimatedSeconds || 10), 0),
    warnings,
  };
  if (projectPath) {
    const dir = path.join(projectPath, '.hydroclaw');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  }
  return plan;
}

export async function readPlan(projectPath) {
  try {
    return JSON.parse(await fs.readFile(path.join(projectPath, '.hydroclaw', 'plan.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Pipeline tasks for hydro-swarm from a ready plan. */
export function toPipelineTasks(plan) {
  return plan.steps
    .filter((s) => s.status === 'ready')
    .map((s) => ({
      id: s.id, skill: s.chosen.skill, params: s.params, dependsOn: s.dependsOn,
      claimChecks: s.claims, capability: s.capability, purpose: s.purpose,
    }));
}

/** Compact text table of a plan, for agents to show the user as-is. */
export function planSummary(plan) {
  const lines = [`Plan: ${plan.title} — status: ${plan.status}`];
  const scripted = plan.steps.filter((s) => s.status === 'needs_script');
  if (scripted.length) {
    lines.push(`Steps using an established package need a short script (see the method's snippet): ${scripted.map((s) => `${s.id} → ${s.chosen.methodId}`).join(', ')}. Pass it via plan_study overrides {step: {method, script}}.`);
  }
  if (plan.missingScope.length) lines.push(`Needs from the user: ${plan.missingScope.join(', ')}`);
  lines.push('', '| # | Step | Tool (runtime) | Method | Why | Alternatives |', '|---|---|---|---|---|---|');
  plan.steps.forEach((s, i) => {
    const c = s.chosen;
    const tool = c ? (c.kind === 'package' ? `${c.methodId} (${c.runtime} package)` : `${c.skill} (${c.runtime})`) : '—';
    const why = c ? c.reasons.join('; ') : s.skipReason || (s.status === 'no_tool' ? 'no tool implements this yet' : 'no runnable option');
    const alts = s.alternatives.map((a) => `${a.key} (${a.runtime}${a.kind === 'package' ? ' package' : ''}, ${a.availability})`).join('; ') || '—';
    const flag = s.status === 'ready' ? '' : ` **[${s.status}]**`;
    lines.push(`| ${i + 1} | ${s.purpose || s.label}${flag} | ${tool} | ${c?.method || '—'} | ${why} | ${alts} |`);
  });
  const data = plan.steps.filter((s) => s.dataAvailability);
  if (data.length) {
    lines.push('', 'Data availability:');
    data.forEach((s) => lines.push(`- ${s.label}: ${s.dataAvailability.status}${s.dataAvailability.detail ? ` — ${s.dataAvailability.detail}` : ''}`));
  }
  if (plan.warnings.length) lines.push('', ...plan.warnings.map((w) => `Note: ${w}`));
  lines.push('', `Estimated run time: ~${Math.max(1, Math.round(plan.estimatedSeconds / 60))} min. Environment: ${[plan.environment.python, plan.environment.r, plan.environment.node].filter(Boolean).join(', ')}.`);
  return lines.join('\n');
}
