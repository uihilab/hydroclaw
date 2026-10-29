# Agents

The agent scopes the question, plans, chooses tools, and explains results. HydroClaw computes, records provenance, and assembles the reporting. The agent reaches HydroClaw only through the `hydroclaw` MCP tools; the project instructions forbid it from running HydroClaw's compute scripts in a shell.

## Providers

Open **Settings** → **Agent**. Providers are grouped as follows.

| Group | Providers | What each needs |
|---|---|---|
| Signed-in assistants | Claude Code, Codex, Antigravity (Gemini) | The CLI installed on this machine and signed in. **Login** opens a terminal that runs the CLI's own sign-in. Claude Code can instead use **Use an Anthropic API key instead of signing in** (API Base URL, API Token, **Verify & Save**). |
| Your key | OpenAI (API key) | An OpenAI API key. Paste it, select **List models**, pick a model the key can use, and select **Save and test**. The key stays on the HydroClaw server (`~/.hydroclaw/endpoints.json`); the model becomes the active **Custom Endpoint** in the chat. |
| Your endpoint | Custom endpoint | A model server you trust. Choose **Request format**: **OpenAI chat completions** (a base URL ending in `/v1` and a model) or **Job API (one prompt in, text out)** (a job URL, model, and response text path). Optional auth header. **Save and test** checks it. |
| On this machine | Ollama, LM Studio | The local server running: Ollama on port 11434, LM Studio on port 1234 (start it from LM Studio's Developer tab). |
| API key in .env | Groq, Together AI, Mistral, Fireworks | `GROQ_API_KEY`, `TOGETHER_API_KEY`, `MISTRAL_API_KEY`, or `FIREWORKS_API_KEY` in `.env`, then restart the server. |

For the three CLIs, HydroClaw registers its `hydroclaw` MCP server: per study for Claude Code, in `~/.codex/config.toml` for Codex, and in `~/.gemini/config/mcp_config.json` for Antigravity CLI (and `~/.gemini/settings.json` for Gemini CLI). Claude Code and Codex also have **Permissions** and **MCP servers** tabs, where you can add other MCP servers for every study.

For a custom endpoint, a local model, or an API-key provider, HydroClaw runs the agent loop itself: it sends the project instructions and the HydroClaw tool list, runs the tools the model calls (HydroClaw tools and project files, no shell), and returns the results. Endpoints are saved in `~/.hydroclaw/endpoints.json` on the HydroClaw host; header values are not sent back to the browser.


## Keeping agent CLIs current

Each CLI's panel in **Settings** → **Agents** shows the installed version, the latest published version, and the command to update when a newer one exists (**Check** looks again; HydroClaw otherwise checks every 12 hours and logs updates when the server starts). It does not update anything on its own.

It also reports CLIs that were retired or replaced. Google retired Gemini CLI for individual accounts (free, AI Pro and AI Ultra) on June 18, 2026. Install Antigravity CLI and run `agy` once to sign in; HydroClaw then uses it for the Gemini provider, with the same studies and tools. Gemini CLI keeps working with paid Gemini API keys and enterprise licences, and `GEMINI_BACKEND=gemini` in `.env` keeps using it.

## The agent tools

Tool definitions are sent on every turn, so only five core tools are registered directly. The rest go through one tool, `hydro`, called as `{tool, args}`; calling it with only `{tool}` returns that tool's arguments, and `find_tools` lists the arguments of the advanced tools that match a query.

**Core tools**

| Tool | What it does |
|---|---|
| `get_study` | Where the study stands, including `nextAction`. The agent calls it first. |
| `find_tools` | Search by topic: ranked analysis options and matching advanced tools |
| `set_scope` | Record the study area, period, datasets with roles, domains, variables, and strata; `confirm: true` once you agree |
| `plan_study` | Build the plan from a goal, a recipe, or explicit steps, without running it |
| `run_plan` | Run the plan as one pipeline; unchanged steps reuse cached results unless `fresh: true` |

**Advanced tools (through `hydro`)**

| Purpose | Tools |
|---|---|
| Method graph | `describe_capability`, `propose_capability`, `list_hydro_skills` |
| Data | `register_dataset`, `list_datasets`, `get_environment` |
| Running | `run_hydro_skill`, `run_hydro_pipeline`, `run_method`, `list_recipes`, `save_recipe` |
| Induction | `register_source`, `retrieve_methods`, `inspect_source`, `register_skills`, `set_references`, `validate_skill`, `promote_skill`, `find_apps` |
| Record | `record_decision`, `trace_output`, `set_budget` |

Set `HYDROCLAW_MCP_TOOLS=all` in the environment to register every tool directly instead of through `hydro`.

## Three kinds of method knowledge

These are easy to confuse. In plain terms:

- **The method graph** (`compute/graph/`) is data. It says what can be computed from what, by which established methods, in which packages, checked against which reference values. The planner reads it. See [Method graph](method-graph.md).
- **Runnable skills** (`compute/skills/<id>/`) are code. Each wraps one implementation in HydroClaw's contract: a `skill.json` manifest (inputs, runtime, capabilities, method, references, validation) and a Python, R, or Node entry point. A plan step runs one directly, in HydroClaw's private environment. They live in three layers: built in, `~/.hydroclaw/skills/` (this instance), and `<study>/.hydroclaw/skills/` (built in one study). **Methods** → **Runnable skills** lists them.
- **Agent procedures** (`skills/hydro-*/SKILL.md`) are instructions. Each is a short procedure the agent reads when a task needs it: how to choose between methods, what to check, what to report, and which graph capabilities to route to. They compute nothing. Every study links them into `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, and `.gemini/skills/`. **Methods** → **Agent procedures** shows them in four groups (Data, Analysis, Spatial and figures, Writing and review), with **Routes to** and, where it applies, **No tool yet**.

A method in the graph can also run without a runnable skill: an established package function becomes a plan step that runs a short script the agent writes (**Package · agent writes script** on the Study page).

## Inducing a missing method

A *hole* is a capability with no runnable implementation. The project instructions tell the agent not to write the method itself, but to find code that already implements it and validate it. **Ask the agent to induce it** in **Missing capabilities** starts this route.

1. **`register_source`.** Pin and index the code: a git repository (`url`), a local folder (`path`), a PyPI package (`package`, optionally `name==version`), or a HydroApps listing (`hydroapp`). Sources are stored, pinned, in `~/.hydroclaw/sources/<id>`, so a skill built from one always runs the same code.
2. **`retrieve_methods`.** Rank the source's functions against the capability or method. Each candidate gets a score from relevance, type fit to the capability's inputs and outputs, and evidence (cited references, tests, licence), with its argument bindings and a ready `register_skills` entry. An empty result means the code lacks the method: register other code rather than writing it. `inspect_source` reads an index directly when needed.
3. **`register_skills`.** Turn the chosen function into a study skill. Check the input bindings it drafted. The skill gets status `induced`, with a curation record (score, bindings, source commit, and licence).
4. **`set_references`.** Record the published values the skill should reproduce.
5. **`validate_skill`.** Run the skill and compare its outputs with the expected values. When all match within tolerance, the skill is `validated`.
6. **`promote_skill`.** Move a validated skill to `~/.hydroclaw/skills/` for every study on this instance.

Then the agent rebuilds the plan. An induced skill that is not yet validated can be planned and run, but it is marked **Induced, not yet validated** wherever its results appear. Only validated skills are cited as reproducing a method.

For a one-off call to an established package, the agent can use `run_method` instead. Induction calls count against the study's induction budget; when it is spent, those tools refuse new work until you raise it (see [Tips](tips.md#token-budget)).
