# Token use

Agent tokens are the main running cost of a study and the main limit on how much work an agent can do in one conversation. HydroClaw is built to spend them only on planning and explaining: the scaffold does the computing, and tool replies give the agent only what it needs to decide the next step. Each study has a budget, every agent turn is counted against it, and the Study page shows where the tokens went.

## How HydroClaw keeps usage low

**The agent plans; HydroClaw runs.** A whole plan runs as one pipeline from a single `run_plan` call, or from **Run plan** on the Study page at no token cost. Steps whose inputs, parameters, and code are unchanged are reused from the cache, so a rerun after a small change recomputes only what changed. Running a recipe needs no agent at all.

**A small tool surface.** Eight core tools (`get_study`, `set_question`, `find_tools`, `set_scope`, `find_data`, `plan_study`, `run_plan`, `notify_user`) and the `hydro` dispatcher are sent with every turn. The other 26 tools are reached through `hydro`, and their descriptions are sent only when the agent asks for one. `find_tools` returns the few matching tools with their signatures instead of the whole catalog.

**Compact replies.** Tool results are capped before they reach the agent: at most six outputs, twelve metrics, and three tables of eight rows, with failed checks only. Everything else stays in the run record. A failed step comes back with its method, its shortened parameters, the start and end of the error, and the columns of the files it read. Scripts and package lists are left out. `set_scope` and `plan_study` return the next action, so the agent does not need to call `get_study` again, and `plan_study` names each script once.

**Ranked methods instead of written code.** The capability index ranks validated skills first, then other skills, then package functions. Package functions with a tested library script are filled in by the planner, so the agent writes no code for them. One `plan_study` call carries every script a plan needs, and scripts are reused across questions.

**Instructions loaded on demand.** The project instructions are short and list what not to read. Each capability's procedure (its methods, checks, reporting, and pitfalls) is a separate file, read only through `describe_capability` when the agent needs it. A skills index lets an agent find a procedure without opening every skill.

**The manuscript from a facts sheet.** Assembly gathers what the run records say into `Reporting/paper/facts.md`. `get_facts` hands each section only its part of the sheet, so the agent drafts Methods without reading the results or any run record.

**Cheap models for cheap tasks.** The Literature digest uses the cheapest model available (a local model, then a small API model, then the smallest model of a signed-in assistant). It is cached by paper list, so a list is summarized once. Paper lists are cached for six hours.

**History kept short for your own models.** For local and API models, HydroClaw runs the agent loop itself. It shortens older tool results and summarizes the conversation when it nears the model's context window.

## Budgets

Each study has a budget in weighted tokens: input, output, and cache writes count in full, and cache reads count at one tenth. The defaults are:

| Stage | Default budget |
|---|---|
| Whole study | 400,000 |
| Scope | 20,000 |
| Data | 30,000 |
| Induction | 120,000 |
| Analysis | 80,000 |
| Manuscript | 120,000 |
| Not tied to a stage | 60,000 |

When a stage runs out, the tools tell the agent to stop and ask you. Requests to induce new methods are refused, and once the whole study's budget is used, a new request is refused before any agent starts, so it costs nothing. The agent raises a budget with `hydro set_budget` only at your request. **Raise budget by 100K** appears on the Study page above 90%. The budget is stored in `.hydroclaw/budget.json`; a default for every study can be set under `tokenBudget` in `~/.hydroclaw/config.json`.

## Where to see usage

- **The Study page.** The bar under the study header reads "Agent tokens used on this study: N of M", with a breakdown by stage. It turns amber above 70% and red above 90%. With several questions, each question in the header shows its own token count.
- **The agent.** `get_study` reports usage by stage against its budget.
- **The chat.** A gauge beside the message box shows how full the model's context window is.
- **The record.** Every agent turn is appended to `.hydroclaw/usage.jsonl`, with its stage, question, provider, model, and input, output, and cache tokens.
- **The benchmark.** Each run records its weighted tokens and cost, and the results table compares arms with and without HydroClaw.

## Measured in the examples

| Study | Agent | Weighted tokens | Source |
|---|---|---|---|
| Gulf compound flooding, three estuaries (scope, plans, runs, and drafts of three manuscript sections) | Codex GPT-6.1 Sol | 468,850 over six requests | `examples/gulf-compound-flooding/records/` |
| Gulf compound flooding, setup request | Antigravity Gemini 4 Argon | 82,134 | `examples/gulf-compound-flooding/records/` |
| Beaverdam Creek 2-D flood simulation (setup and one fix) | Codex GPT-6.1 Sol | 155,173 over two requests; the plan's second run took 4 s with every completed step from the cache | `examples/beaverdam-flood-inundation/records/` |

## Keeping your own usage down

- Ask for one task per message and stop the agent at stage transitions; each turn re-sends the conversation.
- Let the agent search with `find_tools` rather than listing everything.
- Press **Run plan** yourself after the agent builds a plan.
- Start a new conversation for a new task instead of continuing a long one.
- Ask for one manuscript section per request.
