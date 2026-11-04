# HydroClaw workflows

HydroClaw combines conversational agents with reproducible hydrology workflows. The agent helps frame a question and use project tools; the HydroClaw planner turns a study scope into an inspectable plan, and the pipeline runner executes selected compute skills while recording outputs and provenance.

## Plan and run a study

1. Open or create a project and select **Study**.
2. Set the study area and period. For a USGS gage, provide its site number (for example, `01646500`). A recipe may require a location, time period, and datasets; the planner reports missing scope fields before execution.
3. Choose a recipe such as **Flood frequency at a stream gage**, then build the plan.
4. Review each step, selected method, alternatives, data availability, and validation status. Resolve missing scope or unavailable tools before running.
5. Select **Run plan**. HydroClaw executes the planned skills as a pipeline. Follow task status in Study and inspect output files, provenance, claims, and run records in the project.
6. If a step fails, inspect its error and provenance, correct the input or runtime, then rebuild or rerun the affected work.

A study can ask several questions; each question's plan is saved in `.hydroclaw/questions/<id>/plan.json` and the list in `.hydroclaw/questions.json`; study scope and workflow metadata are stored in `workflow_brief.json`. Run outputs remain in the project. The planner does not guarantee a method is scientifically appropriate: review the chosen method, assumptions, validation, and citations before relying on results.

To run the deterministic planning-and-execution smoke check, install the Playwright Chromium browser once with `npx playwright install chromium`, then run `npm run test:hydro-plan`. The check creates an isolated temporary project and a tiny local Node skill; it does not contact a model or external hydrology data service.

### Skills and runtimes

Compute skills live under HydroClaw's `compute/skills/` directory and may also be project-scoped. A skill declares its inputs, runtime, capabilities, method, references, and validation metadata in `skill.json`. Python and R dependencies are installed into HydroClaw's private runtime environments. See [AGENTS.md](https://github.com/uihilab/hydroclaw/blob/main/AGENTS.md) for repository-level implementation conventions and [compute/requirements.txt](https://github.com/uihilab/hydroclaw/blob/main/compute/requirements.txt) for Python runtime dependencies.

### Agent endpoints

HydroClaw includes a built-in agent loop for local model servers and endpoints that do not provide an agent CLI. Open **Settings → Agents → Custom provider** to save an endpoint. The current endpoint formats are:

- **OpenAI chat completions**: set a base URL ending in `/v1` (or the provider's API root), a model name, and optional request headers. HydroClaw appends `/chat/completions`.
- **Job API**: set the job submission URL, model, optional app ID and request parameters, and the dotted response path containing the final text. The endpoint must return a JSON job result; if it returns a job ID while running, HydroClaw polls `<job URL>/<job ID>` until completion.

Use **Save and test** to verify that the endpoint accepts a short request and returns text at the configured response path. The saved endpoint is stored on the HydroClaw host in `~/.hydroclaw/endpoints.json`; header values are not returned to the browser. Treat this file as secret-bearing configuration and restrict access to it. Custom endpoints can point at local or private services, so configure only endpoints you trust.

The agent loop sends the model a tool catalog and project instructions, then executes supported tool calls on the HydroClaw host. It does not provide an unrestricted shell tool. Project file tools are limited to the selected project directory. The model still receives the conversation and the tool results needed for its response; avoid sending data to a hosted endpoint unless its data handling is acceptable for your project.

## Current limitations

- The built-in recipes are starting points. Check that their scope, data sources, assumptions, and selected methods fit the study.
- Not every capability has a runnable or validated implementation on every machine. The plan shows gaps and alternatives when the planner can identify them.
- Job APIs must follow the response shape configured for that endpoint; providers with a different protocol need an adapter.
- Long-running runs depend on the availability of the local machine, configured runtimes, and any remote data or compute services they call.
