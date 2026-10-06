import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  runSkill, runPipeline, getEnvironment, findTools, capabilityCatalog, listRecipes, planStudy, runPlan,
  setScope, recordDecision, runMethod, getStudy,
} from './HydroClient.js';

const server = new McpServer({ name: "HydroClaw-MCP", version: "3.0.0" });

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

const guard = <A,>(fn: (args: A) => Promise<{ value: unknown; isError?: boolean }>) => async (args: A) => {
  try {
    const { value, isError } = await fn(args);
    return text(value, !!isError);
  } catch (e: any) {
    return text({ ok: false, error: e.message }, true);
  }
};

const projectPath = z.string().describe("Absolute path of the current project (your cwd).");

server.tool(
  "list_hydro_skills",
  "HydroClaw's analysis capabilities (data fetch, QA/QC, drought indices, flood frequency, trends, baseflow, water balance, figures) with the ranked tool options for each: skill id, runtime (python/r/node), method, whether it is validated against a reference implementation, whether it can run on this machine, and its params. Call once per session.",
  {},
  guard(async () => ({ value: await capabilityCatalog() })),
);

server.tool(
  "find_tools",
  "Search capabilities by topic (e.g. 'drought', 'flood frequency', 'baseflow', 'SPEI') and get the top 3-4 tool options for each, with the reasons they are ranked that way.",
  { query: z.string() },
  guard(async ({ query }: { query: string }) => ({ value: await findTools(query) })),
);

server.tool(
  "get_environment",
  "What this machine can run: Python/R/Node versions, Quarto/pandoc/TeX for manuscripts, Docker, and which data-service credentials are configured (presence only). Use before recommending a tool that needs something not installed.",
  { refresh: z.boolean().optional() },
  guard(async ({ refresh }: any) => ({ value: await getEnvironment(!!refresh) })),
);

server.tool(
  "list_recipes",
  "Analysis recipes HydroClaw knows (e.g. drought-characterization, flood-frequency, baseflow-water-balance): the question each answers, the scope it needs, and its step count. Pick one for plan_study.",
  {},
  guard(async () => ({ value: await listRecipes() })),
);

server.tool(
  "plan_study",
  "Build the analysis plan for this project, without running anything: fills the study region and period from workflow_brief.json, picks the top-ranked validated tool for each step (with alternatives), checks data availability and runtimes, and saves .hydroclaw/plan.json. Returns a markdown `summary` table — show it to the user as-is and ask them to confirm or swap a tool before run_plan. If status is needs_scope, ask the user for exactly the listed missingScope items. Give recipe_id, or steps [{id, capability, params, dependsOn}] for a custom analysis; params may use {scope.site}, {scope.lat}, {scope.period.start} and {steps.<id>.output_file}.",
  {
    project_path: projectPath,
    recipe_id: z.string().optional(),
    steps: z.array(z.object({
      id: z.string(),
      capability: z.string(),
      params: z.record(z.any()).optional(),
      dependsOn: z.array(z.string()).optional(),
      purpose: z.string().optional(),
      claims: z.array(z.string()).optional(),
      optional: z.boolean().optional(),
    })).optional(),
    overrides: z.record(z.string()).optional().describe("{stepId: skillId} to use an alternative the user chose."),
    skip: z.array(z.string()).optional().describe("Optional step ids to leave out."),
    title: z.string().optional(),
  },
  guard(async (a: any) => {
    const r: any = await planStudy({
      projectPath: a.project_path, recipeId: a.recipe_id, steps: a.steps, overrides: a.overrides, skip: a.skip, title: a.title,
    });
    return { value: r, isError: !r.ok };
  }),
);

server.tool(
  "run_plan",
  "Run the confirmed plan saved by plan_study as one pipeline (parallel where possible) and wait for it. Returns each step's status, quality checks, result and provenance record file. The user can follow progress in HydroClaw's Study view.",
  { project_path: projectPath, max_wall_time_min: z.number().optional() },
  guard(async ({ project_path, max_wall_time_min }: any) => {
    const r: any = await runPlan(project_path, max_wall_time_min);
    return { value: r, isError: !r?.ok };
  }),
);

server.tool(
  "run_hydro_skill",
  "Run one HydroClaw compute skill in the current project and return its result (statistics, output file paths, quality checks, provenance record). File params are paths relative to the project root, e.g. 'Data/raw/q_daily.csv'. Returns ok:false with the error if the skill fails — never assume success without checking ok. Prefer plan_study + run_plan for multi-step analyses.",
  {
    skill_id: z.string().describe("A skill id from list_hydro_skills, e.g. 'hydro-flood-frequency'."),
    params: z.record(z.any()).describe("Skill parameters, e.g. {\"file\": \"Data/raw/q_daily.csv\"}."),
    project_path: projectPath,
  },
  guard(async ({ skill_id, params, project_path }: any) => {
    const result = await runSkill(skill_id, params, project_path);
    return { value: result, isError: !result.ok };
  }),
);

server.tool(
  "run_hydro_pipeline",
  "Run an ad-hoc dependency graph of compute skills when no recipe fits and you already know the exact skills. A task's params can use {steps.<id>.output_file} (or any field of an earlier task's result) to consume that task's output.",
  {
    objective: z.string().describe("Short description of what the pipeline computes."),
    project_path: projectPath,
    tasks: z.array(z.object({
      id: z.string(),
      skill: z.string().describe("Skill id from list_hydro_skills."),
      params: z.record(z.any()).optional(),
      dependsOn: z.array(z.string()).optional(),
      claimChecks: z.array(z.string()).optional(),
    })),
    max_wall_time_min: z.number().optional(),
  },
  guard(async ({ objective, project_path, tasks, max_wall_time_min }: any) => {
    const result: any = await runPipeline(tasks, project_path, objective, max_wall_time_min);
    return { value: result, isError: !result?.ok };
  }),
);

server.tool(
  "set_scope",
  "Record the study scope the user gave you in workflow_brief.json (merged, never overwritten): study_area {type: gage|point|bbox|basin, site?, lat?, lon?, bbox?: {west, south, east, north}, name?}, period {start, end} (YYYY-MM-DD), variables. A USGS site number is resolved to its name, coordinates and drainage area. Set confirm: true once the user has agreed to the scope. The user sees and can edit the same scope in the Study view.",
  {
    project_path: projectPath,
    study_area: z.record(z.any()).optional(),
    period: z.object({ start: z.string().optional(), end: z.string().optional() }).optional(),
    variables: z.array(z.string()).optional(),
    confirm: z.boolean().optional(),
  },
  guard(async (a: any) => {
    const r: any = await setScope(a.project_path, { studyArea: a.study_area, period: a.period, variables: a.variables, confirm: a.confirm });
    return { value: r, isError: !r.ok };
  }),
);

server.tool(
  "run_method",
  "Run an established package method (from find_tools options with kind 'package', e.g. r-egret-wrtds, r-airgr, py-pyet, py-baseflow, py-pynhd, js-hydrolang-data) as a short script you write from the method's snippet. Runs in HydroClaw's private Python env / R library / Node with packages installed on first use; the script is saved to .hydroclaw/scripts and the run is recorded in .hydroclaw/runs. In the script use inputs() for your inputs object, out('name.csv') for output paths, and finish with complete({...}) including output_file and the key numbers. Use this instead of writing an algorithm yourself.",
  {
    project_path: projectPath,
    runtime: z.enum(["python", "r", "node"]),
    script: z.string().describe("Script body. Python and R: helpers are pre-loaded. Node: ES module, helpers in scope (await allowed)."),
    method_id: z.string().optional().describe("Catalog method id the script implements."),
    name: z.string().optional(),
    inputs: z.record(z.any()).optional(),
    packages: z.array(z.string()).optional().describe("pip / CRAN package names (install names)."),
    imports: z.array(z.string()).optional().describe("Python import names when they differ from pip names."),
  },
  guard(async (a: any) => {
    const r: any = await runMethod({ projectPath: a.project_path, runtime: a.runtime, script: a.script, name: a.name,
      inputs: a.inputs, packages: a.packages, imports: a.imports, methodId: a.method_id });
    return { value: r, isError: !r.ok };
  }),
);

server.tool(
  "record_decision",
  "Record an analysis decision and its reason (e.g. 'Used GEV by L-moments instead of LP3', 'Dropped WY1930: partial year'). Decisions appear in the Study view and in the manuscript's methods notes.",
  { project_path: projectPath, what: z.string(), why: z.string().optional(), step: z.string().optional() },
  guard(async ({ project_path, what, why, step }: any) => {
    const r: any = await recordDecision(project_path, what, why, step);
    return { value: r, isError: !r.ok };
  }),
);

server.tool(
  "get_study",
  "Where the study stands: scope, current plan, recent pipelines and runs (with their provenance records), decisions, figures and manuscript files. Use it to resume work or before reporting results.",
  { project_path: projectPath },
  guard(async ({ project_path }: any) => {
    const r: any = await getStudy(project_path);
    return { value: r, isError: !r.ok };
  }),
);

async function run() {
  await server.connect(new StdioServerTransport());
  console.error("HydroClaw MCP Server running on stdio");
}

run().catch((error) => {
  console.error("Fatal error running MCP server:", error);
  process.exit(1);
});
