import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as fs from 'fs';
import * as path from 'path';
import {
  runSkill, runPipeline, getEnvironment, findTools, capabilityCatalog, listRecipes, planStudy, runPlan, findData,
  setScope, recordDecision, writeSection, runMethod, getStudy, checkReadiness, setQuestion, registerDataset, listDatasets, registerSource, inspectSource,
  registerSkills, retrieveMethods, findApps, validateSkill, promoteSkill, setReferences, saveRecipe, setBudget, describeCapability, traceOutput,
  proposeCapability, notifyUser, listComputeNodes, findSites, getFacts,
} from './HydroClient.js';
import { compressToolResult, retrieveOriginal } from './compress.js';

// HydroClaw's MCP surface. It is a thin client over the server's REST API
// (/api/hydro-plan, /api/hydro-fetch, /api/hydro-swarm), so a dedicated
// HydroMCP service can replace this file without touching the scaffold.
//
// Tool definitions are sent on every agent turn, so only the core tools are
// registered with MCP. The others are reached through `hydro` ({tool, args});
// find_tools returns their arguments when a query matches them. Set
// HYDROCLAW_MCP_TOOLS=all to register every tool directly.
//
// server/templates/GEMINI.md lists the core tools' arguments, so Antigravity
// (which reads a tool's schema file before first use, a request each time)
// can call them directly: keep that list in step with the core shapes below.

const server = new McpServer({ name: "HydroClaw-MCP", version: "5.0.0" });

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});

// Large results are compressed through Headroom (compress.ts); errors and retrieved originals are not.
const run = async (fn: () => Promise<any>, tool = '', args?: unknown) => {
  try {
    const value = await fn();
    const isError = !!(value && typeof value === 'object' && value.ok === false);
    const out = typeof value === 'string' ? value : JSON.stringify(value);
    return text(isError || tool === 'headroom_retrieve' ? out : await compressToolResult(tool, args, out), isError);
  } catch (e: any) {
    return text({ ok: false, error: e.message }, true);
  }
};

// The study the agent works in: agents start this server in their working folder, so when a call leaves out
// project_path, that folder is used if it is a HydroClaw study (it has .hydroclaw/ or workflow_brief.json).
function defaultProject(): string | undefined {
  const cwd = process.env.HYDROCLAW_PROJECT || process.cwd();
  return fs.existsSync(path.join(cwd, '.hydroclaw')) || fs.existsSync(path.join(cwd, 'workflow_brief.json')) ? cwd : undefined;
}
const withProject = (a: any) => (a && typeof a === 'object' && !a.project_path && defaultProject() ? { ...a, project_path: defaultProject() } : a);
const project = z.string().optional().describe("Absolute path of the current project (your cwd); defaults to the study this server runs in.");
const goalShape = z.object({ capability: z.string().optional(), type: z.string().optional(), variables: z.array(z.string()).optional(), space: z.string().optional(), params: z.record(z.string(), z.any()).optional() });

type Tool = { name: string; description: string; shape: z.ZodRawShape; handler: (a: any) => Promise<any>; core?: boolean };

const TOOLS: Tool[] = [
  {
    name: "headroom_retrieve", core: true,
    description: "The full content behind a <<ccr:HASH,…>> marker in a compressed HydroClaw result.",
    shape: { hash: z.string().describe("The HASH in the marker.") },
    handler: ({ hash }) => retrieveOriginal(hash),
  },
  // ── Core ──────────────────────────────────────────────────────────────────
  {
    name: "get_study", core: true,
    description: "Where the study stands: its questions, scope, the plan and latest results of one question (question id, else the active one), missing capabilities, datasets, induced skills, decisions, manuscript, token usage and nextAction. Call first.",
    shape: { project_path: project, question: z.string().optional() },
    handler: ({ project_path, question }) => getStudy(project_path, question),
  },
  {
    name: "check_readiness", core: true,
    description: "Whether the analysis is enough for a manuscript, only for a technical report, or still partial: per question, each gap (unanswered or ad-hoc steps, missing uncertainty the method's reporting requires, unchecked assumptions, unvalidated methods, no comparison in a replication, missing figures) with how to close it. Run it when results are in and before assembling the manuscript; close the gaps you can, and tell the user which remain.",
    shape: { project_path: project },
    handler: ({ project_path }) => checkReadiness(project_path),
  },
  {
    name: "set_question", core: true,
    description: "A study is one paper with one or more questions, each with its own plan and runs. Without id: add a question (text; places: domain, gauge or station ids from the scope, omit for all; period?, variables?). With id: change it. Returns its id (q1, q2…) for plan_study and run_plan.",
    shape: {
      project_path: project, id: z.string().optional(), text: z.string().optional(),
      places: z.array(z.string()).optional(), period: z.object({ start: z.string().optional(), end: z.string().optional() }).optional(),
      variables: z.array(z.string()).optional(),
    },
    handler: ({ project_path, ...a }) => setQuestion(project_path, a),
  },
  {
    name: "find_tools", core: true,
    description: "Search by topic (e.g. 'flood frequency', 'induce skill', 'register data'): ranked analysis options (validated skills, induced skills, packages) and the arguments of matching advanced tools for `hydro`.",
    shape: { query: z.string(), project_path: project.optional() },
    handler: async ({ query, project_path }) => ({ capabilities: await findTools(query, project_path), tools: matchTools(query) }),
  },
  {
    name: "set_scope", core: true,
    description: "Record the study spec (merged by id): study_area {site (USGS gage; fills lat, lon, huc, state), sites [gage ids], stations [weather station ids], huc, state, bbox, lat, lon, name}, period, datasets [{id, role: reference|evaluated|observation|input, registered?}], domains [{id, bbox?|huc?|site?|geometryFile?, parent?}], variables [{id, units?}], strata (season|month|year|decade|water_year), units (si|us: what figures and tables report in; by default US customary for places in the US, SI elsewhere; ask the user). confirm: true once the user agrees. Returns the study's nextAction.",
    shape: {
      project_path: project,
      study_area: z.record(z.string(), z.any()).optional(),
      period: z.object({ start: z.string().optional(), end: z.string().optional() }).optional(),
      datasets: z.array(z.record(z.string(), z.any())).optional(),
      domains: z.array(z.record(z.string(), z.any())).optional(),
      variables: z.array(z.any()).optional(),
      strata: z.array(z.string()).optional(),
      units: z.enum(['si', 'us']).nullable().optional(),
      confirm: z.boolean().optional(),
    },
    handler: (a) => setScope(a.project_path, { studyArea: a.study_area, period: a.period, datasets: a.datasets, domains: a.domains, variables: a.variables, strata: a.strata, units: a.units, confirm: a.confirm }),
  },
  {
    name: "find_data", core: true,
    description: "Data discovery before planning: for each variable (default the study's), the catalog datasets and your registered data that hold it, best first, each with whether it covers the study area and period, its resolution and record, the credentials it needs and whether a fetch skill implements it. query searches dataset names and providers instead. Data that cannot serve the study is left out (include_uncovered shows it). Route a plan through one with plan_study prefer.",
    shape: { project_path: project.optional(), variables: z.array(z.string()).optional(), query: z.string().optional(), question: z.string().optional(), include_uncovered: z.boolean().optional(), limit: z.number().optional() },
    handler: ({ project_path, variables, query, question, include_uncovered, limit }) =>
      findData({ projectPath: project_path, variables, query, question, includeUncovered: include_uncovered, limit }),
  },
  {
    name: "plan_study", core: true,
    description: "Build the plan without running it. goal {capability | type 'kind<time,space>[vars]:role', variables?, space?, params?} (a two-input method takes one variable per input, e.g. ['discharge','precipitation']), or goals [goal, …] composed into one graph that shares data and transforms: the method graph adds the data, transforms, assumption checks, a look at each dataset and a figure of each result. Or recipe_id, or steps [{id, capability, params, dependsOn, forEach?}]; params may use {scope.*}, {each.<key>.<field>}, {steps.<id>.<field>}, and another question's results {questions.<qid>.steps.<id>.<field>}. Shape the graph yourself: prefer / avoid [dataset or capability ids] steer the composition; edits {add: [steps], remove: [ids], replace: {id: {capability?, method?, params?, dependsOn?}}} change the composed or recipe steps (ids are in the summary); a step may use a capability the graph lacks (a hole: hydro propose_capability). overrides {step: skillOrMethod} swaps tools. question: which question the plan answers (default the active one). Holes = capabilities with no tool: induce them (find_tools 'induce'). Returns the study's nextAction.",
    shape: {
      project_path: project,
      question: z.string().optional(),
      goal: goalShape.optional(),
      goals: z.array(goalShape).optional(),
      prefer: z.array(z.string()).optional(),
      avoid: z.array(z.string()).optional(),
      explore: z.boolean().optional(),
      edits: z.object({ add: z.array(z.record(z.string(), z.any())).optional(), remove: z.array(z.string()).optional(), replace: z.record(z.string(), z.record(z.string(), z.any())).optional() }).optional(),
      recipe_id: z.string().optional(),
      steps: z.array(z.record(z.string(), z.any())).optional(),
      overrides: z.record(z.string(), z.any()).optional(),
      skip: z.array(z.string()).optional(),
      title: z.string().optional(),
    },
    handler: (a) => planStudy({
      projectPath: a.project_path, goal: a.goal, goals: a.goals, prefer: a.prefer, avoid: a.avoid, explore: a.explore, edits: a.edits,
      recipeId: a.recipe_id, steps: a.steps, overrides: a.overrides, skip: a.skip, title: a.title, question: a.question,
    }),
  },
  {
    name: "run_plan", core: true,
    description: "Run a question's confirmed plan as one pipeline (no further turns needed); unchanged steps reuse cached results unless fresh: true. To run steps on a compute node (hydro list_compute_nodes), pass node (every step) or placement {step id | capability | '*': node id | 'local'}; node_options {step | '*': {partition, time, gpus, cpus, mem, account}} for Slurm.",
    shape: {
      project_path: project, question: z.string().optional(), max_wall_time_min: z.number().optional(), fresh: z.boolean().optional(),
      node: z.string().optional(), placement: z.record(z.string(), z.string()).optional(), node_options: z.record(z.string(), z.any()).optional(),
    },
    handler: ({ project_path, max_wall_time_min, fresh, question, node, placement, node_options }) =>
      runPlan(project_path, max_wall_time_min, !!fresh, question, { node, placement, nodeOptions: node_options }),
  },

  {
    name: "notify_user", core: true,
    description: "Message the user in their chat app (Discord, Telegram, Slack or WhatsApp, set up in Settings → Messaging): a short result, a question, or figures (files: study-relative paths). Use it when work needs their review or a decision; their reply comes back as the next message.",
    shape: { project_path: project, message: z.string(), files: z.array(z.string()).optional() },
    handler: ({ project_path, message, files }) => notifyUser(project_path, message, files || []),
  },

  // ── Advanced (via `hydro`) ────────────────────────────────────────────────
  {
    name: "find_sites",
    description: "Find sites, stations, gages and wells in an area (default: the study's area): USGS stream gages, wells, lakes, springs and estuaries, NOAA tide gauges, GHCN-Daily weather stations, NRCS SNOTEL and Water Quality Portal sites, each with the span of its record, longest first. Use it to choose the study site, then set_scope.",
    shape: {
      project_path: project.optional(),
      types: z.array(z.enum(["stream", "well", "lake", "spring", "estuary", "tide", "weather", "snow", "water_quality"])).optional(),
      bbox: z.array(z.number()).optional(), point: z.array(z.number()).optional(), radius_km: z.number().optional(),
      min_years: z.number().optional(), limit: z.number().optional(),
    },
    handler: ({ project_path, types, bbox, point, radius_km, min_years, limit }) =>
      findSites({ projectPath: project_path, types, bbox, point, radiusKm: radius_km, minYears: min_years, limit }),
  },
  {
    name: "list_compute_nodes",
    description: "Compute nodes the user registered (Settings → Compute): id, name, type (direct SSH machine or Slurm cluster), whether plans can reach it (usableByPlans), whether the user lets agents place steps on it (agentsAllowed) and run agent-written or registered code there (agentCodeAllowed), Slurm defaults, and the size above which outputs stay on the node. Place steps only on a node with agentsAllowed, and only when the user asked for it.",
    shape: {},
    handler: () => listComputeNodes(),
  },
  {
    name: "describe_capability",
    description: "Method graph: one capability's typed inputs/outputs, params, assumptions with their checks, methods (procedure, references, implementations, validation sources) and what it feeds. Without capability: counts per domain and connectivity.",
    shape: { capability: z.string().optional(), project_path: project.optional() },
    handler: ({ capability, project_path }) => describeCapability(capability, project_path),
  },
  {
    name: "propose_capability",
    description: "Add a capability the method graph lacks, in the project layer (<project>/.hydroclaw/graph/domains/<domain>.json, status proposed), or with layer 'user' for every study on this instance (~/.hydroclaw/graph), so the planner can use it. Written only when the graph lint and the contribution rules pass; otherwise returns the errors. capabilities {id: {label, family, in, out, params?, assumptions?, needs_data?}}; methods {id: {capability, label, procedure, references, validation [{kind, source}], implementations? [{runtime, package, function}]}}; new variables {id: {label, units, cf?}}, references {id: {doi|url, cite}}, families {id: label}, datasets as needed. Ids must be new to the shared graph. dry_run checks without writing.",
    shape: {
      project_path: project, domain: z.string(), label: z.string().optional(),
      capabilities: z.record(z.string(), z.any()), methods: z.record(z.string(), z.any()),
      variables: z.record(z.string(), z.any()).optional(), references: z.record(z.string(), z.any()).optional(),
      families: z.record(z.string(), z.string()).optional(), datasets: z.record(z.string(), z.any()).optional(),
      layer: z.enum(["project", "user"]).optional(), dry_run: z.boolean().optional(),
    },
    handler: ({ project_path, dry_run, ...proposal }) => proposeCapability(project_path, { ...proposal, dryRun: !!dry_run }),
  },
  {
    name: "trace_output",
    description: "Provenance of one output file: the runs (skill, method, record) and source files behind it, from the project's PROV graph.",
    shape: { project_path: project, file: z.string() },
    handler: ({ project_path, file }) => traceOutput(project_path, file),
  },
  {
    name: "list_hydro_skills",
    description: "Index of analysis capabilities grouped by domain and family.",
    shape: { project_path: project.optional() },
    handler: ({ project_path }) => capabilityCatalog(project_path),
  },
  {
    name: "get_environment",
    description: "Runtimes (Python/R/Node), Quarto/TeX and configured data credentials on this machine.",
    shape: { refresh: z.boolean().optional() },
    handler: ({ refresh }) => getEnvironment(!!refresh),
  },
  {
    name: "register_dataset",
    description: "Register data the user already has (file or folder; netcdf|zarr|parquet|csv), used in place. variables: {canonical: {var, units, toUnits?, scale?, offset?, agg?}}. produces: {port: 'kind<time,space>[variables]'} types it for the method graph, so plans use it as a source (e.g. {flow: 'series<daily,point>[discharge]'}). scope: project|user.",
    shape: {
      project_path: project, id: z.string(), path: z.string(), format: z.string().optional(), pattern: z.string().optional(),
      variables: z.record(z.string(), z.any()).optional(), grid: z.record(z.string(), z.any()).optional(), period: z.record(z.string(), z.any()).optional(),
      description: z.string().optional(), scope: z.enum(["project", "user"]).optional(),
      produces: z.record(z.string(), z.string()).optional(),
    },
    handler: ({ project_path, ...d }) => registerDataset(project_path, d),
  },
  {
    name: "list_datasets", description: "Registered datasets visible to this project.",
    shape: { project_path: project }, handler: ({ project_path }) => listDatasets(project_path),
  },
  {
    name: "list_recipes", description: "Known analysis recipes (core, user, project) as 'id: title'. A study's workflow (get_study) already names its recipe.",
    shape: { project_path: project.optional() }, handler: ({ project_path }) => listRecipes(project_path),
  },
  {
    name: "save_recipe", description: "Save a question's plan (with its fan-out) as a reusable recipe. question_id: which question's plan (default the active one); question: the recipe's question text. layer: project|user.",
    shape: { project_path: project, id: z.string(), title: z.string().optional(), question: z.string().optional(), question_id: z.string().optional(), layer: z.enum(["project", "user"]).optional() },
    handler: ({ project_path, question_id, ...a }) => saveRecipe(project_path, { ...a, questionId: question_id }),
  },
  {
    name: "run_hydro_skill", description: "Run one skill now (file params relative to the project).",
    shape: { skill_id: z.string(), params: z.record(z.string(), z.any()), project_path: project },
    handler: ({ skill_id, params, project_path }) => runSkill(skill_id, params, project_path),
  },
  {
    name: "run_hydro_pipeline", description: "Run an ad-hoc graph of skills when no recipe fits. Params may use {steps.<id>.<field>}.",
    shape: {
      objective: z.string(), project_path: project,
      tasks: z.array(z.object({ id: z.string(), skill: z.string(), params: z.record(z.string(), z.any()).optional(), dependsOn: z.array(z.string()).optional(), claimChecks: z.array(z.string()).optional() })),
      max_wall_time_min: z.number().optional(),
    },
    handler: ({ objective, project_path, tasks, max_wall_time_min }) => runPipeline(tasks, project_path, objective, max_wall_time_min),
  },
  {
    name: "run_method",
    description: "Run a short script against an established package in HydroClaw's private env (helpers: inputs(), out('file'), complete({...})). Prefer register_skills when the method will be reused.",
    shape: {
      project_path: project, runtime: z.enum(["python", "r", "node"]), script: z.string(),
      method_id: z.string().optional(), name: z.string().optional(), inputs: z.record(z.string(), z.any()).optional(),
      packages: z.array(z.string()).optional(), imports: z.array(z.string()).optional(),
    },
    handler: (a) => runMethod({ projectPath: a.project_path, runtime: a.runtime, script: a.script, name: a.name, inputs: a.inputs, packages: a.packages, imports: a.imports, methodId: a.method_id }),
  },
  {
    name: "register_source",
    description: "Induce skill, step 1: pin and index a code source: url (git repository), path (local folder), package (PyPI name or name==version) or hydroapp (HydroApps listing slug). Then retrieve_methods.",
    shape: { project_path: project, url: z.string().optional(), path: z.string().optional(), package: z.string().optional(), hydroapp: z.string().optional(), ref: z.string().optional(), doi: z.string().optional() },
    handler: ({ project_path, ...src }) => registerSource(project_path, src),
  },
  {
    name: "retrieve_methods",
    description: "Induce skill, step 2: rank functions of the registered sources as implementations of a graph node (capability or method): type fit to its ports, relevance, evidence (cited references, tests, licence), with port bindings and a ready register_skills entry. Also lists HydroApps listings for the node.",
    shape: { project_path: project.optional(), capability: z.string().optional(), method: z.string().optional(), query: z.string().optional(), sources: z.array(z.string()).optional(), k: z.number().optional(), catalog: z.boolean().optional() },
    handler: ({ project_path, ...o }) => retrieveMethods(project_path, o),
  },
  {
    name: "find_apps",
    description: "HydroApps catalog (models, workflows, notebooks, datasets from the hydrology community): query = search; slug = one listing (authors, licence, versions, scores; for a container, the settings a run may change with types, units and ranges).",
    shape: { query: z.string().optional(), slug: z.string().optional(), type: z.enum(["PWA", "WORKFLOW", "NOTEBOOK", "CONTAINER", "EXTERNAL", "GRADIS", "BUNDLE", "DATASET", "COLLECTION"]).optional() },
    handler: (o) => findApps(o),
  },
  {
    name: "inspect_source",
    description: "Read a source's index directly (no args = modules; module = its functions with signatures; query = matching functions), when retrieve_methods is not enough. Paged.",
    shape: { source_id: z.string(), module: z.string().optional(), query: z.string().optional(), page: z.number().optional() },
    handler: ({ source_id, module, query, page }) => inspectSource(source_id, { module, query, page }),
  },
  {
    name: "register_skills",
    description: "Induce skill, step 3: turn source functions into project skills. Each {id, capability, function: '<module.py>:<fn>', inputs?: {<arg>: {from: param|csv|csv_column|json|netcdf|path|constant, param?, type?, column?, value?, optional?}}, output?: {name, caption, units}}. Omitted inputs are drafted from the signature and returned for review.",
    shape: { project_path: project, source_id: z.string(), skills: z.array(z.record(z.string(), z.any())) },
    handler: ({ project_path, source_id, skills }) => registerSkills(project_path, source_id, skills),
  },
  {
    name: "set_references",
    description: "Induce skill, step 4: record published values to reproduce [{id, label, value, units?, source?, rel?, abs?}].",
    shape: { project_path: project, references: z.array(z.record(z.string(), z.any())) },
    handler: ({ project_path, references }) => setReferences(project_path, references),
  },
  {
    name: "validate_skill",
    description: "Induce skill, step 5: run a skill and compare outputs with expected values, expect [{path: 'metrics.<name>' | field, ref?, value?, rel?, abs?}]. All pass → validated.",
    shape: { project_path: project, skill_id: z.string(), params: z.record(z.string(), z.any()), expect: z.array(z.record(z.string(), z.any())) },
    handler: ({ project_path, skill_id, params, expect }) => validateSkill(project_path, skill_id, params, expect),
  },
  {
    name: "promote_skill", description: "Move a validated project skill to the user's library for reuse in other projects.",
    shape: { project_path: project, skill_id: z.string(), force: z.boolean().optional() },
    handler: ({ project_path, skill_id, force }) => promoteSkill(project_path, skill_id, !!force),
  },
  {
    name: "get_facts", description: "The facts one manuscript section is drafted from, from Reporting/paper/facts.md: data, methods or results (results optionally for one question id), with units, period, length targets, citation keys and their APA 7 forms; all for the author's sections. Read these instead of the whole file.",
    shape: { project_path: project, section: z.enum(["data", "methods", "results", "all"]), question: z.string().optional() },
    handler: async ({ project_path, section, question }) => getFacts(project_path, section, question),
  },
  {
    name: "write_section", description: "Write one manuscript section of Reporting/paper/manuscript.qmd: data (study area and data), methods or results, drafted from the facts get_facts {section} returns; the author's sections (abstract, introduction, discussion, conclusions) only when the user asks. Returns styleIssues (house-style violations with their fixes: fix them and save again), any numbers no run record explains, and the words written against the section's target; the user approves each section. Keywords, highlights and the back-matter statements (acknowledgments, funding, competing, credit) are slots too; the last four only from what the user states.",
    shape: { project_path: project, section: z.enum(["data", "methods", "results", "abstract", "introduction", "discussion", "conclusions", "keywords", "highlights", "acknowledgments", "funding", "competing", "credit"]), text: z.string() },
    handler: ({ project_path, section, text }) => writeSection(project_path, section, text),
  },
  {
    name: "record_decision", description: "Record an analysis decision and its reason (Study view, manuscript).",
    shape: { project_path: project, what: z.string(), why: z.string().optional(), step: z.string().optional(), question: z.string().optional() },
    handler: ({ project_path, what, why, step, question }) => recordDecision(project_path, what, why, step, question),
  },
  {
    name: "set_budget", description: "Set the study's hard cap in weighted tokens (only when the user asks): total. There is no fixed budget: a study pauses near the cost its plans estimate and the user's next message continues it; the hard cap is the only refusal.",
    shape: { project_path: project, total: z.number().optional(), perStage: z.record(z.string(), z.number()).optional() },
    handler: ({ project_path, ...b }) => setBudget(project_path, b),
  },
];

const ALL = process.env.HYDROCLAW_MCP_TOOLS === 'all';
const advanced = TOOLS.filter((t) => !t.core);

// Compact argument signature: name?: type
function signature(shape: z.ZodRawShape): string {
  const typeName = (s: any): string => {
    const def = s?._def;
    if (!def) return 'any';
    if (def.typeName === 'ZodOptional' || def.typeName === 'ZodDefault') return typeName(def.innerType);
    if (def.typeName === 'ZodEnum') return def.values.join('|');
    return ({ ZodString: 'string', ZodNumber: 'number', ZodBoolean: 'boolean', ZodArray: 'array', ZodObject: 'object', ZodRecord: 'object' } as Record<string, string>)[def.typeName] || 'any';
  };
  return Object.entries(shape).map(([k, s]: [string, any]) => `${k}${s.isOptional?.() ? '?' : ''}: ${typeName(s)}`).join(', ');
}

const usage = (t: Tool) => ({ tool: t.name, args: signature(t.shape), description: t.description });

function matchTools(query: string) {
  if (ALL) return [];
  const words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  return advanced
    .map((t) => ({ t, score: words.filter((w) => `${t.name} ${t.description}`.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => usage(x.t));
}

for (const t of ALL ? TOOLS : TOOLS.filter((x) => x.core)) {
  server.tool(t.name, t.description, t.shape, (a: any) => run(() => t.handler(withProject(a)), t.name, a));
}

if (!ALL) {
  server.tool("hydro",
    `Run an advanced HydroClaw tool: {tool, args}. Call with only {tool} to get its arguments. Tools: ${advanced.map((t) => t.name).join(', ')}.`,
    { tool: z.string(), args: z.record(z.string(), z.any()).optional() },
    ({ tool, args }) => run(async () => {
      const t = advanced.find((x) => x.name === tool) || TOOLS.find((x) => x.name === tool);
      if (!t) return { ok: false, error: `Unknown tool "${tool}". Tools: ${advanced.map((x) => x.name).join(', ')}` };
      if (!args) return usage(t);
      const parsed = z.object(t.shape).safeParse(withProject(args));
      if (!parsed.success) {
        // run_method runs a script the agent writes; a method HydroClaw already has runs another way.
        const hint = t.name === 'run_method' && !args.script
          ? ' run_method needs a script you write. For gages, wells or stations in an area use find_sites; to run an existing skill use run_hydro_skill {skill_id, params}; for an analysis use plan_study.'
          : '';
        return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ') + hint, args: signature(t.shape) };
      }
      return t.handler(parsed.data);
    }, tool, args));
}

async function main() {
  await server.connect(new StdioServerTransport());
  console.error(`HydroClaw MCP Server running on stdio (${ALL ? 'all tools' : 'core tools + hydro'})`);
}

main().catch((error) => {
  console.error("Fatal error running MCP server:", error);
  process.exit(1);
});
