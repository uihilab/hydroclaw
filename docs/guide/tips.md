# Tips

Practical habits and fixes, drawn from how HydroClaw and its agent instructions work.

## Phrasing goals

- **State the question, the place, and the period in one message.** For example: "Trend in annual 7-day low flow at USGS 01646500, 1950–2023." The agent asks once for anything missing: study area, period, datasets and their roles (reference, evaluated, observation), variables, and strata (season, decade, water year).
- **Name the analysis when you know it.** A capability id from **Methods** (`trend.monotonic`) or an output type (`table<static,point>[sea_level]:return_levels`) lets the planner compose the plan directly. Add the variables for general methods such as trend tests.
- **Compare datasets or places with fan-out.** Ask for one plan over "each dataset × each domain"; the agent uses `forEach` instead of repeating steps, and the Study page shows one card with a status per instance.
- **Expect pauses.** At each stage transition the agent summarizes what was done and what comes next, then waits for you.
- **Ask for numbers, not adjectives.** The agent is told to report numbers with their run records, not qualifiers such as "significant improvement".

## Re-running

- **Run again** reuses cached results for unchanged steps. Only steps whose skill, parameters, or input files changed, or whose outputs were deleted or edited, run again.
- To recompute everything, ask the agent to run the plan with `fresh: true`.
- After you change the scope, select **Rebuild plan** before running.
- To try another implementation for one step, open **Why this tool** and select **Use this**; the plan is rebuilt with that choice.
- A run stops at 60 minutes of wall-clock time by default. The agent can pass a longer `max_wall_time_min` to `run_plan`.
- If the server restarts during a run, the run shows as interrupted and its running steps as failed. Select **Run again**; completed steps come from the cache.

## Token budget

Each study has a token budget, shown in the bar under the Study header. Weighted tokens count cache reads at one tenth.

| Stage | Default budget |
|---|---|
| Whole study | 400,000 |
| Scope | 20,000 |
| Data | 30,000 |
| Induction | 120,000 |
| Analysis | 80,000 |
| Manuscript | 120,000 |
| Not tied to a stage | 60,000 |

When a stage or the study runs out, the tools tell the agent to stop and ask you. To raise it, say so: the agent calls `hydro set_budget` only at your request, and the new budget is stored in `.hydroclaw/budget.json`. A default for every study can be set under `tokenBudget` in `~/.hydroclaw/config.json`.

To keep usage down, let the agent search with `find_tools` instead of listing everything, and keep one conversation per task.

## Recipes

A recipe is a saved plan. The built-in ones are in `compute/recipes/`. After a plan works, ask the agent to save it (`save_recipe`) to the study (`<study>/.hydroclaw/recipes/`) or to this instance (`~/.hydroclaw/recipes/`). Recipes saved to this instance appear under **Ready-made analyses** in every study; the agent sees all three layers through `list_recipes`.

## Provenance

- Every run writes a record in `.hydroclaw/runs/`: the skill, method, runtime, versions, parameters, input and output fingerprints, and results.
- To see where a file came from, ask the agent to trace it by path (for example a CSV in `Analysis/outputs/`). The agent calls `trace_output`, which lists the runs and source files behind it.
- Ask the agent to record choices with `record_decision` ("Used water years because…"). They appear under **Decisions** and in the manuscript.
- Figures in Python method scripts use `hydro_style` (`apply_publication_style`, `finalize_figure`, which writes 300-dpi PNG and PDF).

## Where files live

| Path | Contents |
|---|---|
| `~/HydroClaw/<study>/` | The study (change the folder in Settings → **Studies**) |
| `workflow_brief.json` | Scope, workflow title, recipe |
| `.hydroclaw/questions.json` | The study's questions and which one is active |
| `.hydroclaw/questions/<id>/plan.json` | Each question's plan |
| `.hydroclaw/runs/`, `.hydroclaw/pipelines/` | Run records and pipeline runs |
| `.hydroclaw/cache/` | Cached step results |
| `.hydroclaw/datasets.json`, `decisions.jsonl`, `usage.jsonl` | Registered data, decisions, token use |
| `.hydroclaw/skills/`, `recipes/`, `graph/` | Study-layer skills, recipes, and capabilities |
| `Data/raw/`, `Figures/`, `Analysis/outputs/` | Fetched data, figures, outputs |
| `Reporting/paper/` | Manuscript, references, review |
| `~/.hydroclaw/` | Instance layer: `skills/`, `recipes/`, `graph/`, `sources/`, `datasets.json`, `endpoints.json`, `config.json` |

Deleting a study from **Studies** moves its folder to the `.deleted` folder of the studies folder; move it back to restore it.

## Common errors and fixes

| Message or symptom | Fix |
|---|---|
| "Plan is 'needs_scope', not ready to run" | Set what "Needs from the scope" lists, confirm the scope, and rebuild the plan. |
| "No plan to run. Build one first" | Choose an analysis and select **Build plan**. |
| "… is not a USGS site number" or "USGS site … not found" | Enter the 8- to 15-digit site number, with or without `USGS-`. |
| "R is not installed (Rscript not found)" | Install R from CRAN, or set `RSCRIPT_BIN` to the `Rscript` path, then restart. |
| "Failed to create venv … Is Python 3 installed and on PATH?" | Install Python 3.10 or later and run `node scripts/setup-python-env.js`. |
| "Unresolved references …: the upstream step did not report that field" | An upstream step did not return a value a later step needs. Ask the agent to fix the step parameters and re-plan. |
| "Token budget for this project is used up" | Decide whether to raise the budget or simplify the request. |
| "Already in the shared graph: …" | Choose a new id, or change the existing entry by pull request. |
| **Agent error** banner in the agent panel | Usage limits, sign-in, or a model server error. Check Settings → **Agent**. |
| Changes in `src/` do not show | The server serves `dist/`: run `npm run build`. |
| Shell tab fails with `posix_spawnp failed` | `npm rebuild node-pty --build-from-source` |
| `npm install` fails on `better-sqlite3` | Use Node 22 instead of Node 25 and reinstall. |
