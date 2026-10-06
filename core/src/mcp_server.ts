import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  runSkill, runPipeline, getEnvironment, findTools, capabilityCatalog, listRecipes, planStudy, runPlan,
  setScope, recordDecision, runMethod, getStudy, registerDataset, listDatasets, registerSource, inspectSource,
  registerSkills, validateSkill, promoteSkill, setReferences, saveRecipe, setBudget,
} from './HydroClient.js';

// HydroClaw's MCP surface. It is a thin client over the server's REST API
// (/api/hydro-plan, /api/hydro-fetch, /api/hydro-swarm), so a dedicated
// HydroMCP service can replace this file without touching the scaffold.
// Tool descriptions are kept short: they are sent on every agent turn.

const server = new McpServer({ name: "HydroClaw-MCP", version: "4.0.0" });

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});

const guard = (fn: (args: any) => Promise<any>) => async (args: any) => {
  try {
    const value = await fn(args);
    return text(value, value && typeof value === 'object' && value.ok === false);
  } catch (e: any) {
    return text({ ok: false, error: e.message }, true);
  }
};

const project = z.string().describe("Absolute path of the current project (your cwd).");

// ── Orientation ──────────────────────────────────────────────────────────────
server.tool("get_study",
  "Where the study stands: scope, plan status, latest run with key results, missing capabilities, datasets, induced skills, decisions, manuscript state, token usage and nextAction. Call first when resuming.",
  { project_path: project },
  guard(({ project_path }) => getStudy(project_path)));

server.tool("list_hydro_skills",
  "One-line index of analysis capabilities and their top tool. Use find_tools for parameters, alternatives and package snippets.",
  { project_path: project.optional() },
  guard(({ project_path }) => capabilityCatalog(project_path)));

server.tool("find_tools",
  "Search capabilities by topic; returns the top options (validated skills, induced skills, established packages with snippets).",
  { query: z.string(), project_path: project.optional() },
  guard(({ query, project_path }) => findTools(query, project_path)));

server.tool("get_environment", "Runtimes (Python/R/Node), Quarto/TeX and configured data credentials on this machine.",
  { refresh: z.boolean().optional() },
  guard(({ refresh }) => getEnvironment(!!refresh)));

// ── Scope and data ───────────────────────────────────────────────────────────
server.tool("set_scope",
  "Record the study spec (merged by id): study_area, period, datasets [{id, role: reference|evaluated|observation|input, registered?: <dataset id>}], domains [{id, bbox?|huc?|site?|geometryFile?, parent?}], variables [{id, units?}], strata (season|month|year|decade|water_year). confirm: true once the user agrees.",
  {
    project_path: project,
    study_area: z.record(z.any()).optional(),
    period: z.object({ start: z.string().optional(), end: z.string().optional() }).optional(),
    datasets: z.array(z.record(z.any())).optional(),
    domains: z.array(z.record(z.any())).optional(),
    variables: z.array(z.any()).optional(),
    strata: z.array(z.string()).optional(),
    confirm: z.boolean().optional(),
  },
  guard((a) => setScope(a.project_path, { studyArea: a.study_area, period: a.period, datasets: a.datasets, domains: a.domains, variables: a.variables, strata: a.strata, confirm: a.confirm })));

server.tool("register_dataset",
  "Register data the user already has (file or folder; netcdf|zarr|parquet|csv) to use in place, no copying. variables: {canonical: {var, units, toUnits?, scale?, offset?, agg?}}. scope: project (default) or user.",
  {
    project_path: project, id: z.string(), path: z.string(), format: z.string().optional(), pattern: z.string().optional(),
    variables: z.record(z.any()).optional(), grid: z.record(z.any()).optional(), period: z.record(z.any()).optional(),
    description: z.string().optional(), scope: z.enum(["project", "user"]).optional(),
  },
  guard(({ project_path, ...d }) => registerDataset(project_path, d)));

server.tool("list_datasets", "Registered datasets visible to this project.", { project_path: project },
  guard(({ project_path }) => listDatasets(project_path)));

// ── Plan and run ─────────────────────────────────────────────────────────────
server.tool("list_recipes", "Known analysis recipes (core, user, project).", { project_path: project.optional() },
  guard(({ project_path }) => listRecipes(project_path)));

server.tool("plan_study",
  "Build the plan without running it. Give recipe_id or steps [{id, capability, params, dependsOn, forEach?: {dataset: '{scope.datasets}', domain: '{scope.domains}'}}]. Params may use {scope.*}, {each.<key>.<field>}, {steps.<id>.<field>}, {steps.<id>[*].<field>}. Show the returned summary to the user; resolve 'holes' by inducing skills. overrides {step: skillOrMethod | {method, script}} swaps tools.",
  {
    project_path: project,
    recipe_id: z.string().optional(),
    steps: z.array(z.record(z.any())).optional(),
    overrides: z.record(z.any()).optional(),
    skip: z.array(z.string()).optional(),
    title: z.string().optional(),
  },
  guard((a) => planStudy({ projectPath: a.project_path, recipeId: a.recipe_id, steps: a.steps, overrides: a.overrides, skip: a.skip, title: a.title })));

server.tool("run_plan", "Run the confirmed plan as one pipeline; unchanged steps reuse cached results unless fresh: true.",
  { project_path: project, max_wall_time_min: z.number().optional(), fresh: z.boolean().optional() },
  guard(({ project_path, max_wall_time_min, fresh }) => runPlan(project_path, max_wall_time_min, !!fresh)));

server.tool("save_recipe", "Save the current plan (with its fan-out) as a reusable recipe. layer: project (default) or user.",
  { project_path: project, id: z.string(), title: z.string().optional(), question: z.string().optional(), layer: z.enum(["project", "user"]).optional() },
  guard(({ project_path, ...a }) => saveRecipe(project_path, a)));

server.tool("run_hydro_skill", "Run one skill now (file params relative to the project). Check ok.",
  { skill_id: z.string(), params: z.record(z.any()), project_path: project },
  guard(({ skill_id, params, project_path }) => runSkill(skill_id, params, project_path)));

server.tool("run_hydro_pipeline", "Run an ad-hoc graph of skills when no recipe fits. Params may use {steps.<id>.<field>}.",
  {
    objective: z.string(), project_path: project,
    tasks: z.array(z.object({ id: z.string(), skill: z.string(), params: z.record(z.any()).optional(), dependsOn: z.array(z.string()).optional(), claimChecks: z.array(z.string()).optional() })),
    max_wall_time_min: z.number().optional(),
  },
  guard(({ objective, project_path, tasks, max_wall_time_min }) => runPipeline(tasks, project_path, objective, max_wall_time_min)));

server.tool("run_method",
  "Run a short script against an established package (find_tools option kind 'package') in HydroClaw's private env. Use inputs(), out('file'), complete({...}). Prefer register_skills when the method will be reused.",
  {
    project_path: project, runtime: z.enum(["python", "r", "node"]), script: z.string(),
    method_id: z.string().optional(), name: z.string().optional(), inputs: z.record(z.any()).optional(),
    packages: z.array(z.string()).optional(), imports: z.array(z.string()).optional(),
  },
  guard((a) => runMethod({ projectPath: a.project_path, runtime: a.runtime, script: a.script, name: a.name, inputs: a.inputs, packages: a.packages, imports: a.imports, methodId: a.method_id })));

// ── Growing the graph: induce skills from published code ────────────────────
server.tool("register_source",
  "Pin and index a code source for skill induction: url (git, user's own credentials) or path (local folder). Returns counts; then use inspect_source.",
  { project_path: project, url: z.string().optional(), path: z.string().optional(), ref: z.string().optional(), doi: z.string().optional() },
  guard(({ project_path, ...src }) => registerSource(project_path, src)));

server.tool("inspect_source",
  "Read a source's index compactly: no args = modules; module = its functions with signatures; query = matching functions. Paged.",
  { source_id: z.string(), module: z.string().optional(), query: z.string().optional(), page: z.number().optional() },
  guard(({ source_id, module, query, page }) => inspectSource(source_id, { module, query, page })));

server.tool("register_skills",
  "Turn source functions into project skills (status induced). Each: {id, capability, function: '<module.py>:<fn>', inputs: {<arg>: {from: param|csv|csv_column|json|netcdf|path|constant, param?, type?, column?, value?, optional?}}, output?: {name, caption, units}, description?, methodsText?, references?}. HydroClaw writes the adapters.",
  { project_path: project, source_id: z.string(), skills: z.array(z.record(z.any())) },
  guard(({ project_path, source_id, skills }) => registerSkills(project_path, source_id, skills)));

server.tool("set_references",
  "Record published values to reproduce: [{id, label, value, units?, source?, rel?, abs?}] (e.g. from the paper's tables).",
  { project_path: project, references: z.array(z.record(z.any())) },
  guard(({ project_path, references }) => setReferences(project_path, references)));

server.tool("validate_skill",
  "Run a skill and compare outputs with expected values: expect [{path: 'metrics.<name>' | result field, ref?: <reference id>, value?, rel?, abs?}]. All pass → validated.",
  { project_path: project, skill_id: z.string(), params: z.record(z.any()), expect: z.array(z.record(z.any())) },
  guard(({ project_path, skill_id, params, expect }) => validateSkill(project_path, skill_id, params, expect)));

server.tool("promote_skill", "Move a validated project skill to the user's library for reuse in other projects.",
  { project_path: project, skill_id: z.string(), force: z.boolean().optional() },
  guard(({ project_path, skill_id, force }) => promoteSkill(project_path, skill_id, !!force)));

// ── Bookkeeping ──────────────────────────────────────────────────────────────
server.tool("record_decision", "Record an analysis decision and its reason (shown in the Study view and manuscript).",
  { project_path: project, what: z.string(), why: z.string().optional(), step: z.string().optional() },
  guard(({ project_path, what, why, step }) => recordDecision(project_path, what, why, step)));

server.tool("set_budget", "Change this project's token budget (only when the user asks): total and/or perStage {scope, data, induction, analysis, manuscript, other}.",
  { project_path: project, total: z.number().optional(), perStage: z.record(z.number()).optional() },
  guard(({ project_path, ...b }) => setBudget(project_path, b)));

async function run() {
  await server.connect(new StdioServerTransport());
  console.error("HydroClaw MCP Server running on stdio");
}

run().catch((error) => {
  console.error("Fatal error running MCP server:", error);
  process.exit(1);
});
