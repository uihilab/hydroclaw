/**
 * server/utils/capabilities.js
 * ────────────────────────────
 * Capability index over compute skills, and ranking of the implementations
 * of a capability. Several skills (different runtimes or methods) may
 * implement one capability; a plan shows the top options with reasons so
 * the user can see why a tool was chosen and swap it.
 *
 * Ranking, in order: HydroClaw skills validated against a reference
 * implementation; other HydroClaw skills (run without any script); then
 * established packages from compute/methods/catalog.json, which the agent
 * runs with a short script. Within each group: runnable now, then runnable
 * after an automatic private-environment install, then estimated runtime.
 * Options whose runtime isn't installed are listed last with what to install.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { listSkills } from './skillRunner.js';
import { getInfra, runtimeStatus } from './infra.js';
import { R_LIB_DIR } from '../../scripts/setup-r-env.js';
import { venvPythonPath } from '../../scripts/setup-python-env.js';
import { loadGraph } from './graph.js';
import { libraryMethods, libraryUsage } from './methodLibrary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPUTE_DIR = path.join(__dirname, '..', '..', 'compute');
const TOP_N = 4;

const RUNNER_BY_RUNTIME = { python: 'hydro-run-python', r: 'hydro-run-r', node: 'hydro-run-node', container: 'hydro-run-python' };

// Established packages: the hand-written catalog plus every implementation in
// the method graph (compute/graph), one entry per method × implementation.
function loadMethods(projectPath) {
  let catalog = [];
  try {
    catalog = JSON.parse(fs.readFileSync(path.join(COMPUTE_DIR, 'methods', 'catalog.json'), 'utf8')).methods || [];
  } catch {}
  const seen = new Set(catalog.map((m) => `${m.capability}|${m.function}`));
  const graph = loadGraph({ projectPath });
  for (const m of Object.values(graph.methods)) {
    for (const impl of m.implementations || []) {
      const key = `${m.capability}|${impl.function}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const pkg = impl.package;
      catalog.push({
        id: `${m.id}@${impl.runtime}:${impl.package}`,
        graphMethod: m.id,
        capability: m.capability,
        runtime: impl.runtime,
        ...(impl.runtime === 'container' ? { image: impl.image, sizeGB: impl.size_gb ?? null, publisher: impl.publisher || null } : {}),
        packages: impl.runtime === 'container' ? [] : [pkg],
        imports: impl.runtime === 'python' ? [impl.import || PY_IMPORT[pkg.toLowerCase()] || pkg.replace(/-/g, '_').toLowerCase()] : undefined,
        function: impl.function,
        citation: (m.references || [])[0],
        docs: impl.docs || null,
        summary: `${m.label}${m.validation?.length ? ` (reference values: ${m.validation[0].source})` : ''}`,
        graphValidation: m.validation || [],
        snippet: impl.call || null,
      });
    }
  }
  return catalog;
}

const STAGE_BY_FAMILY = { figures: 'figure', qaqc: 'prepare', temporal: 'prepare', sampling: 'prepare', climatology: 'prepare', spatial: 'prepare' };

// Capabilities: the method graph, with older entries of compute/capabilities.json kept for ids the graph lacks.
function loadTaxonomy(projectPath) {
  let legacy = {};
  try {
    legacy = JSON.parse(fs.readFileSync(path.join(COMPUTE_DIR, 'capabilities.json'), 'utf8')).capabilities || {};
  } catch {}
  const out = { ...legacy };
  for (const c of Object.values(loadGraph({ projectPath }).capabilities)) {
    const stage = c.id.startsWith('fetch') ? 'data' : STAGE_BY_FAMILY[c.family] || legacy[c.id]?.stage || 'analysis';
    out[c.id] = { ...legacy[c.id], label: c.label, stage, domain: c.domain, family: c.family, in: c.in, out: c.out, produces: legacy[c.id]?.produces || Object.values(c.out || {})[0] };
  }
  return out;
}

function sitePackagesDir() {
  const venv = path.dirname(path.dirname(venvPythonPath()));
  if (process.platform === 'win32') return path.join(venv, 'Lib', 'site-packages');
  const lib = path.join(venv, 'lib');
  const py = fs.existsSync(lib) ? fs.readdirSync(lib).find((d) => d.startsWith('python')) : null;
  return py ? path.join(lib, py, 'site-packages') : null;
}

function listDirLower(dir) {
  try {
    return new Set(fs.readdirSync(dir).map((d) => d.toLowerCase()));
  } catch {
    return new Set();
  }
}

const BASE_R = new Set(['base', 'stats', 'utils', 'graphics', 'grDevices', 'methods', 'splines', 'parallel', 'tools']);
const PY_IMPORT = { 'scikit-learn': 'sklearn', pyyaml: 'yaml', 'python-dateutil': 'dateutil', 'pillow': 'PIL', 'xarray-regrid': 'xarray_regrid', salib: 'SALib', ngiab_data_preprocess: 'data_processing' };

/** Packages a skill still needs installed in HydroClaw's private environment. */
function missingPackages(skill) {
  const pkgs = skill.requiredRuntimePackages || [];
  if (!pkgs.length) return [];
  if (skill.runtime === 'r') {
    const have = listDirLower(R_LIB_DIR);
    return pkgs.filter((p) => !BASE_R.has(p) && !have.has(p.toLowerCase()));
  }
  if (skill.runtime === 'python') {
    const have = listDirLower(sitePackagesDir());
    return pkgs.filter((p) => !have.has(p.toLowerCase().replace(/-/g, '_')));
  }
  return [];
}

// An established package from compute/methods/catalog.json, run through the
// runtime's generic runner with a short script the agent writes from `snippet`.
function describeMethod(m, infra) {
  if (m.runtime === 'container') return describeContainer(m, infra);
  const status = runtimeStatus(infra, m.runtime);
  const imports = m.imports || m.packages || [];
  const missing = status.runnable ? missingPackages({ runtime: m.runtime, requiredRuntimePackages: imports }) : [];
  const availability = !status.runnable ? 'unavailable' : missing.length ? 'installs_on_first_use' : 'ready';
  const reasons = [`established package: ${m.function}${m.citation ? ` [${m.citation}]` : ''}`];
  if (!status.runnable) reasons.push(`${status.reason}${status.install ? ` — install from ${status.install}` : ''}`);
  else if (missing.length) reasons.push(`first run installs ${(m.packages || []).join(', ')} into HydroClaw's private ${m.runtime === 'r' ? 'R library' : 'Python env'}`);
  reasons.push('runs as an agent-written script via run_method');
  return {
    kind: 'package',
    skill: RUNNER_BY_RUNTIME[m.runtime],
    methodId: m.id,
    name: m.id,
    runtime: m.runtime,
    method: m.summary,
    function: m.function,
    packages: m.packages || [],
    imports: m.imports || null,
    citation: m.citation || null,
    docs: m.docs || null,
    snippet: m.snippet || null,
    references: m.citation && !m.citation.startsWith('http') ? [m.citation] : [],
    validated: false,
    established: true,
    validation: null,
    graphValidation: m.graphValidation || [],
    availability,
    estimatedSeconds: 30,
    reasons,
    // Below any runnable HydroClaw skill (which needs no script), above nothing.
    score: 40 + (availability === 'ready' ? 50 : availability === 'installs_on_first_use' ? 40 : 0) - 0.5,
  };
}

// Whether an image reference is already on this machine: by digest when the graph pins one, else by repository:tag.
function imagePresent(infra, image) {
  const have = infra.runtimes.container?.images || [];
  const [ref, digest] = String(image || '').split('@');
  return have.some((h) => (digest ? h.digest === digest : h.ref === ref || h.ref === `${ref}:latest`));
}

// A published model image. It ranks below every installable package (a container is the
// heavier environment) and is pulled only when a chosen step runs it.
function describeContainer(m, infra) {
  const status = runtimeStatus(infra, 'container');
  const present = status.runnable && imagePresent(infra, m.image);
  const availability = !status.runnable ? 'unavailable' : present ? 'ready' : 'pulls_on_first_use';
  const size = m.sizeGB ? ` (about ${m.sizeGB} GB)` : '';
  const reasons = [`published image ${m.image.split('@')[0]}${m.publisher ? ` from ${m.publisher}` : ''}: ${m.function}${m.citation ? ` [${m.citation}]` : ''}`];
  if (!status.runnable) reasons.push(`${status.reason}${status.install ? ` — ${status.install}` : ''}`);
  else if (!present) reasons.push(`first run pulls the image${size}; later runs use the local copy`);
  reasons.push('runs in a container with only the step folder mounted; the image digest is recorded');
  return {
    ...describeMethod({ ...m, runtime: 'python', packages: [], imports: [] }, infra),
    runtime: 'container',
    image: m.image,
    sizeGB: m.sizeGB ?? null,
    availability,
    reasons,
    // Below every runnable package (ready 89.5, installs on first use 79.5).
    score: 40 + (availability === 'ready' ? 35 : availability === 'pulls_on_first_use' ? 20 : 0) - 0.5,
  };
}

function describe(skill, infra) {
  const status = runtimeStatus(infra, skill.runtime);
  const missing = status.runnable ? missingPackages(skill) : [];
  const validated = skill.validation?.result === 'pass';
  const reasons = [];
  if (validated) {
    reasons.push(`validated against ${skill.validation.against}${skill.validation.value ? ` (${skill.validation.value})` : ''}`);
  } else {
    reasons.push('not yet validated against a reference implementation');
  }
  let availability;
  if (!status.runnable) {
    availability = 'unavailable';
    reasons.push(`${status.reason}${status.install ? ` — install from ${status.install}` : ''}`);
  } else if (missing.length) {
    availability = 'installs_on_first_use';
    reasons.push(`first run installs ${missing.join(', ')} into HydroClaw's private ${skill.runtime === 'r' ? 'R library' : 'Python env'}`);
  } else {
    availability = 'ready';
  }
  // Trust tier: validated core > validated user/community > validated project
  // > other core skills > induced (unvalidated) skills. Packages rank below
  // any runnable skill (see describeMethod).
  const tier = validated ? (skill.scope === 'core' ? 100 : skill.scope === 'user' ? 95 : 90)
    : skill.status === 'induced' ? 20 : 60;
  if (skill.status === 'induced') reasons.push(`induced from ${skill.source?.repo || skill.source?.path || 'a source'}${skill.source?.commit ? `@${String(skill.source.commit).slice(0, 8)}` : ''}; not yet validated`);
  // A skill whose method a newer standard replaced (Bulletin 17B by 17C) ranks below its replacement.
  if (skill.supersededBy) reasons.unshift(`superseded by ${skill.supersededBy.method}: ${skill.supersededBy.note || ''}`.trim());
  const score = tier + 60
    + (availability === 'ready' ? 50 : availability === 'installs_on_first_use' ? 40 : 0)
    - Math.min(skill.estimatedSeconds || 30, 600) / 60
    - (skill.supersededBy ? 45 : 0);
  return {
    kind: 'skill',
    skill: skill.id,
    name: skill.name,
    runtime: skill.runtime,
    method: skill.method || skill.description,
    references: skill.references || [],
    validated,
    validation: skill.validation || null,
    scope: skill.scope || 'core',
    status: skill.status || 'core',
    source: skill.source || null,
    availability,
    estimatedSeconds: skill.estimatedSeconds || null,
    reasons,
    score,
  };
}

/** Full index: capability id -> { label, stage, produces, options: ranked implementations }. */
export async function capabilityIndex({ refresh = false, projectPath } = {}) {
  const [skills, infra] = await Promise.all([listSkills(projectPath), getInfra({ refresh })]);
  const taxonomy = loadTaxonomy(projectPath);
  const index = {};
  for (const [id, meta] of Object.entries(taxonomy)) index[id] = { id, ...meta, options: [] };
  for (const skill of skills) {
    for (const cap of skill.capabilities || []) {
      index[cap] ??= { id: cap, label: cap, stage: null, produces: null, options: [] };
      const fixed = skill.capabilityParams?.[cap];
      index[cap].options.push({ ...describe(skill, infra), ...(fixed ? { fixedParams: fixed } : {}) });
    }
  }
  for (const m of loadMethods(projectPath)) {
    if (!RUNNER_BY_RUNTIME[m.runtime]) continue;
    for (const cap of [m.capability, ...(m.also || [])]) {
      index[cap] ??= { id: cap, label: cap.replace(/[._]/g, ' '), stage: null, produces: null, options: [] };
      index[cap].options.push(describeMethod(m, infra));
    }
  }
  // A package option with a library script needs no agent-written code: it runs as a plan step. One whose graph
  // method records a check against reference values (a published table or another implementation) is a validated
  // HydroClaw method and ranks with validated user skills; otherwise it ranks first among package options.
  const library = new Set(await libraryMethods().catch(() => []));
  const usage = await libraryUsage().catch(() => ({}));
  for (const entry of Object.values(index)) {
    for (const o of entry.options) {
      if (o.kind !== 'package' || !library.has(o.methodId)) continue;
      o.library = true;
      if (usage[o.methodId]) o.usage = usage[o.methodId];
      const checks = (o.graphValidation || []).filter((v) => /cross_implementation|published|reproduction/.test(v.kind || '') && /\d/.test(v.source || ''));
      o.reasons = ['HydroClaw library method: a reviewed script that runs as a plan step (no agent-written code)', ...(o.reasons || []).filter((r) => !/agent-written script/.test(r))];
      if (checks.length) {
        o.validated = true;
        o.validation = { against: checks[0].source, url: checks[0].url || null };
        o.reasons.splice(1, 0, `validated: ${checks[0].source}`);
        // ranks like a validated core skill: HydroClaw maintains the script and its check
        o.score = 100 + 60 + (o.availability === 'ready' ? 50 : o.availability === 'installs_on_first_use' ? 40 : 0) - 0.5;
      } else {
        o.score += 0.4;
      }
    }
  }
  for (const entry of Object.values(index)) {
    entry.options.sort((a, b) => b.score - a.score);
    entry.options.forEach((o, i) => { o.rank = i + 1; o.recommended = i === 0 && o.availability !== 'unavailable'; });
  }
  return { index, infra };
}

/** Top implementations of one capability. */
export async function rankCapability(capabilityId, { limit = TOP_N, projectPath } = {}) {
  const { index } = await capabilityIndex({ projectPath });
  const entry = index[capabilityId];
  if (!entry) return null;
  return { ...entry, options: entry.options.slice(0, limit), totalOptions: entry.options.length };
}

/**
 * Search capabilities by id, label, or the name/method/tags of their
 * implementations. Returns matching capabilities with their top options.
 */
export async function findTools(query, { limit = TOP_N, projectPath } = {}) {
  const { index } = await capabilityIndex({ projectPath });
  const skills = await listSkills(projectPath);
  const terms = String(query || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  const haystack = (entry) => {
    const impl = skills.filter((s) => (s.capabilities || []).includes(entry.id));
    return [entry.id, entry.label, entry.domain, entry.family, ...impl.flatMap((s) => [s.id, s.name, s.method, s.description, ...(s.tags || [])]),
      ...entry.options.filter((o) => o.kind === 'package').flatMap((o) => [o.methodId, o.method, o.function, ...(o.packages || [])])]
      .filter(Boolean).join(' ').toLowerCase();
  };
  const own = (entry) => `${entry.id} ${entry.label}`.toLowerCase();
  return Object.values(index)
    .map((entry) => ({
      entry,
      // A term in the capability's own id/label counts more than one found only in an implementation's description.
      hits: terms.filter((t) => haystack(entry).includes(t)).length + 2 * terms.filter((t) => own(entry).includes(t)).length,
    }))
    // A capability without an implementation (a hole, or one just proposed) is listed when the
    // query names it, so it can be planned and filled; at equal hits it ranks below runnable ones.
    .filter(({ entry, hits }) => (terms.length === 0 || hits > 0) && (entry.options.length > 0 || (terms.length > 0 && terms.some((t) => own(entry).includes(t)))))
    .sort((a, b) => b.hits - a.hits || (b.entry.options.length > 0) - (a.entry.options.length > 0))
    .map(({ entry }) => ({ ...entry, options: entry.options.slice(0, limit), totalOptions: entry.options.length }));
}
