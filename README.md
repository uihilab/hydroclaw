<div align="center">
  <img src="public/hydroclaw-logo.svg" alt="HydroClaw" width="128" height="128">
  <h1>HydroClaw</h1>
  <p><strong>Agentic hydrology and environmental workflows, with provenance and reliability.</strong></p>
</div>

HydroClaw is a platform for computational research in hydrology and the environmental sciences with language-model agents driven analysis and execution. The agent receives a research question with location and period and resolves an analysis plan over a typed method hypergraph containing hydrological and hydroclimatological methodologies. HydroClaw retrieves data, executes established implementations in isolated Python, R, Node, Docker containers, and Shell environments, records the provenance of every result, and assembles a drafted manuscript from the run records.

![The study page: research questions with the state of their plans and runs, the next step, token use against the budget, and the agent docked beside the questions.](docs/images/study.png)

## Research questions, plans, and runs

Work is organized in projects (studies in the interface), each corresponding to one research scope. A project holds one or more research questions, the locations of interest, and periods. Its folder (under `~/HydroClaw` by default) holds the data, the run records, and a drafted manuscript. Each research question passes through five stages:

1. **Scope.** Locations include points of interest, regions drawn on the map, or several domains within one project, and each question names the places it uses. The user sets the scope on the map or instructs the agent to use it. Datasets are matched to the scope by spatial and temporal coverage and by variable from a growing list of 87 open datasets registered in the method graph that include station networks, reanalyses, gridded forcing, satellite products, CMIP6 projections, and elevation and land-cover data.
2. **Data.** The datasets that cover the scope are listed with their access requirements; files the user already holds are registered in place and made explicitely available for the agents to use.
3. **Analysis.** The plan is a hyperpath over the method graph from the available data to the requested result: retrieval, transforms, the analysis method, and the diagnostics that test the method's assumptions. Each step lists its alternative implementations. The plan runs as one pipeline in dependency order, and unchanged steps reuse cached results.
4. **Results.** Tables, figures, animations, and assumption checks, each traced to its run record in `.hydroclaw/runs/`.
5. **Manuscript.** `Reporting/paper/manuscript.qmd` is generated from the run records (study area, data, methods with parameters and references, results, and data and software availability). The agent writes only the narrative sections.

![The Studies page: every project on one map, with its place, its analysis, and the stage it has reached.](docs/images/studies.png)

The agent is docked beside the project and acts only on the user's request. It works through the `hydroclaw` MCP tools (`get_study`, `find_tools`, `set_scope`, `plan_study`, `run_plan`, and `hydro` for the remainder) and does not write ad-hoc analysis scripts. Example outputs from interactions through Antigravity and Codex are shown below:

<p>
  <img src="docs/images/agent-antigravity-request.png" width="32%" alt="The instruction to Antigravity: three Gulf estuaries with their tide gauges, river gages, and period; set the scope, add a question per estuary, plan each with the recipe, and stop when the plans are ready.">
  <img src="docs/images/agent-antigravity-plan.png" width="32%" alt="Antigravity reports the confirmed scope, the datasets (NOAA CO-OPS, USGS NWIS, and HURDAT2), and the three questions with their plans ready.">
</p>

<p>
  <img src="docs/images/agent-request.png" width="32%" alt="The instruction to Codex: the area, the period, the question, and the data, with no method named; Codex sets the scope, adds the question, and plans.">
  <img src="docs/images/agent-plan.png" width="32%" alt="Codex reports the plan as ready: inputs, review, the 2-D flood simulation with a roughness sensitivity, and the outputs; nothing has been run.">
  <img src="docs/images/agent-fix.png" width="32%" alt="A step that violated HydroClaw's figure rules is returned to Codex, which corrects the labels and re-plans without rerunning the simulations.">
</p>

## The method graph

`compute/graph/` holds the method graph as data: variables; typed capabilities, which are hyperedges between data types such as `series<daily,point>[discharge]`; methods with their procedures; implementations in established packages; validation cases and references; datasets with their access and coverage; and assumptions linked to the diagnostics that test them. Planning is a hyperpath search over this graph. When a method has no implementation, the agent registers code that implements it (a paper's repository, a package, or a local folder). HydroClaw indexes the code, wraps the function as a skill, and checks the skill against published values. Until the check passes, plans may use the skill, but it ranks below validated implementations and is marked "Induced, not yet validated". See [compute/graph/README.md](compute/graph/README.md).

![The Methods page with the whole method hypergraph: capabilities grouped by domain (hydrology, hydroclimate, snow and ice, flash floods, urban hydrology, statistics, geospatial, water quality, and ocean and coastal), linked where one capability's output fills another's input.](docs/images/hypergraph.png)

![The Methods page: one capability of the method graph with the datasets and transforms that feed it, and the assumption checks and analyses that use it.](docs/images/method-graph.png)

Compute skills (`compute/skills/<id>/`) wrap validated implementations in Python, R, Node, or required shell scripting. The agent procedures in `skills/` are generated from the graph with one per capability (`skills/capabilities/<domain>/<id>.md`, enabling methods with the conditions for each, checks, quantities to report, and known pitfalls) and one per domain (`skills/hydro-<domain>/SKILL.md`). The writing, review, and replication procedures are written by hand. See [skills/README.md](skills/README.md).

## Example projects

[examples/gulf-compound-flooding](examples/gulf-compound-flooding) demonstrates storm-surge extremes and their dependence on river discharge at Galveston, Pensacola, and Apalachicola bays, 1990–2023. Codex (GPT-6.1 Sol medium effort) and Antigravity (Gemini 4 Argon low effort) each ran it under the same instructions, and each instance retains its plans, scripts, tables, figures, provenance records, and token use. The data are not included; each dataset record holds its request, so rerunning the plans retrieves them.

![The Gulf project on the method hypergraph, framed on its plan with the domains its steps belong to: the planner resolves the question back to data, then each step runs once all its inputs exist.](docs/images/hypergraph-gulf.gif)

![How the plan of one bay's question connects: the tide-gauge, river-flow, and hurricane-track datasets on the left, the methods from the method graph in the middle, and figures and checks on the right.](docs/images/plan.png)

![The Gulf results: the three bays compared on shared axes, drawn by a skill from the recipe's figure specifications, with the study map and data coverage.](docs/images/comparison.png)

[examples/beaverdam-flood-inundation](examples/beaverdam-flood-inundation) contains a 2-D flood simulation of 16 May 2014 on Beaverdam Creek, Virginia using a shallow-water solver on the GPU over the USGS 3DEP terrain, forced by the observed 15-minute inflow, with a baseline and three roughness cases. Codex planned it from instructions that named the data but not the method.

![The Beaver Dam project on the method hypergraph, framed on its plan with the domains its steps belong to: the DEM and the gauge record, the completeness check, the FluxCell simulation for the baseline and two roughness cases, then the maps and the hydrograph.](docs/images/hypergraph-flood.gif)

![How the Beaver Dam plan connects: the DEM and the 15-minute gauge record in the first wave, the three FluxCell simulations and the hydrograph in the second, and the depth map in the third.](docs/images/plan-flood.png)

<p>
  <img src="docs/images/flood-max-depth.png" width="49%" alt="Maximum flood depth over the Beaverdam Creek valley from the baseline FluxCell run (Manning n = 0.035), on the hillshaded 3DEP terrain.">
  <img src="docs/images/flood-animation.gif" width="49%" alt="Water depth through the event, 16 May 2014, from the baseline FluxCell run, as the flood skill wrote it.">
</p>


Smaller worked examples, each a study run from its recipe without agent requests, with associated plan, run records, tables, figures, and a README of what each step reported:

- [examples/snowpack-trends-pikes-peak-glen-cove](examples/snowpack-trends-pikes-peak-glen-cove): peak snow water equivalent with timing, melt rate, snowfall fraction, snow drought, and rain-on-snow at Glen Cove SNOTEL, with the lag to Fountain Creek streamflow, Colorado, 2005–2026.
- [examples/snowpack-trends-niwot-co](examples/snowpack-trends-niwot-co): snowpack trends at Niwot SNOTEL, Colorado Front Range, 1992–2024.
- [examples/water-supply-forecast-michigan-river-co](examples/water-supply-forecast-michigan-river-co): April–July volume forecast for the Michigan River from April 1st snow water equivalent at two SNOTEL stations, with hindcast skill.
- [examples/rating-curve-shifts-guadalupe-hunt-tx](examples/rating-curve-shifts-guadalupe-hunt-tx): rating-curve fit and shifts from field measurements of the Guadalupe River at Hunt, Texas.

## Token use

Agent tokens are the running cost of a study, and HydroClaw is designed to spend them on planning and explanation only. A plan runs as one pipeline from a single `run_plan` call, or from **Run plan** on the Study page with no agent involved, and unchanged steps are reused from the cache. Eight core tools and a dispatcher are sent with each turn; the other 26 tools are described only when the agent asks for one. Tool replies are capped (six outputs, twelve metrics, three tables of eight rows, failed checks only), and the full results stay in the run records. The planner fills in package calls that have a tested library script, so the agent writes no code for them. Capability procedures load on demand through `describe_capability`, and each manuscript section reads only its part of the facts sheet through `get_facts`.

Each study has a token budget, 400,000 weighted tokens by default with a share per stage. Cache reads count at one tenth of the budget. When a stage runs out, the tools tell the agent to stop and ask the user for further tokens, allocated on screen. Once the study's budget is used, a new request is refused before any agent starts. The Study page shows usage against the budget by stage and by question, and every turn is recorded in `.hydroclaw/usage.jsonl`. In the Gulf example, Codex took the three-estuary study from scope to drafted Methods and Results in 468,850 weighted tokens over six requests. [Token use](docs/guide/tokens.md) describes each mechanism.

## Agents

Settings → Agent lists the providers:

- **Signed-in assistants:** Claude Code, Codex, and Antigravity (Gemini).
- **Endpoint or key:** an OpenAI API key, or any job or OpenAI-compatible endpoint (for example, a lab-hosted model); HydroClaw runs the agent loop itself.
- **Local models:** Ollama and LM Studio.
- **API key in `.env`:** Groq, Together AI, Mistral, and Fireworks.

Settings → Environment shows the runtimes available on the machine (Python, R, Node, Docker, Quarto, and TeX) and which data credentials are present. HydroClaw verifies that credentials exist; it never requests, reads, or stores them.

## Security constraints and risks

HydroClaw runs as a single user on the researcher's computer, and everything it starts (the server, the agent tools, and the analysis code) runs under that operating-system account without a sandbox. It binds to `127.0.0.1` by default, accepts API calls only from its own pages, issues expiring sessions, and gives agents a separate token that cannot reach the compute panel or the terminals. Compute nodes are reached with keys held in the SSH agent or in a key file the user keeps; no password or private key is stored. Agents may place steps on a node, or run agent-written and induced code there, only when the user enables each on that node. Clusters that require multi-factor authentication for every connection cannot run plans, and processes of the same account, agents included, can use the account's keys and tokens. [SECURITY.md](SECURITY.md) states each control, constraint, and residual risk, and how to report a vulnerability.

## Quick start

Requirements: [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 22 LTS (20 and 24 also work; 25 does not), Python 3.10 or later on `PATH` (`python` on Windows, `python3` on macOS and Linux), and at least one agent provider (Claude Code, Codex, Antigravity CLI, a local model server, or an API key). R, Quarto, and Docker are optional.

### On a computer with nothing installed

HydroClaw needs Git, Node.js 22 LTS, and Python 3.10 or later; R, Quarto, and a container engine can be added later.

**Windows** (PowerShell):

```powershell
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
winget install --id Python.Python.3.12 -e
```

Close and reopen PowerShell, then check that `node -v`, `git --version`, and `python --version` print versions. If `python` opens the Microsoft Store instead, turn off the `python.exe` and `python3.exe` entries under Settings → Apps → Advanced app settings → App execution aliases.

**macOS** (Terminal): the Xcode Command Line Tools provide Git and a compiler, Homebrew provides Python (the `python3` of the Command Line Tools is 3.9, too old), and nvm provides Node.js 22:

```bash
xcode-select --install
brew install python
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Open a new terminal, then:

```bash
nvm install 22
```

**Linux** (Debian or Ubuntu):

```bash
sudo apt update && sudo apt install -y git python3 python3-venv build-essential curl
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Open a new terminal, then:

```bash
nvm install 22
```

Then follow the install steps below, and install and sign in to one agent provider ([Agents](docs/guide/agents.md)). With only Docker installed, HydroClaw also runs in a container ([Containers](docs/guide/docker.md#running-hydroclaw-in-a-container)).

Newer npm releases (11.16 and later) skip dependency install scripts that a project does not approve, and npm 12 refuses dependencies fetched from a URL. HydroClaw's `package.json` approves the install scripts it needs and its `.npmrc` allows its one URL dependency, so `npm install` needs no extra flags.

### Install

```bash
git clone https://github.com/uihilab/hydroclaw.git
cd hydroclaw
npm install
cp .env.example .env
node scripts/setup-python-env.js
npm run dev
```

If `npm run dev` reports that dependencies are missing, `npm install` did not finish: run it again and read its first error ([Getting started](docs/guide/getting-started.md#if-npm-install-fails) lists the causes). The app is served at `http://localhost:5200` (or the port set in `.env`). R methods require `node scripts/setup-r-env.js` once R is installed. Packages install into `compute/.venv` and `compute/.Rlib`, never into the user's global environments.

HydroClaw runs three ways: installed as above; inside a Docker container; or deploying compute across an SSH machine or a Slurm cluster (Settings → Compute, see [Compute nodes](docs/guide/compute.md)). With Docker, `docker compose up -d --build` builds and starts HydroClaw at `http://localhost:3100`, with studies in `./HydroClaw-studies` and settings, sign-ins, and installed packages in volumes. Models that their developers publish as container images (SNOW-17 in NextGen, OGGM, PyGEM) run through Docker, Podman, Apptainer, or Singularity, on the user's computer or on a Slurm cluster, with only the step folder mounted and the image digest recorded. [Containers](docs/guide/docker.md) covers both.

## Documentation

The documentation is published at <https://uihilab.github.io/hydroclaw/> from `docs/`. The user guide is also available on the Docs page inside the app with getting started, studies, the method graph, adding a capability, data, agents, token use, and tips. Agent CLIs (Claude Code, Codex, Antigravity, and Cursor) are checked for updates and retirements in Settings → Agents. Google retired Gemini CLI for individual accounts in June 2026; HydroClaw runs Antigravity CLI (`agy`) for the Gemini provider when it is installed.

## Configuration

`.env` holds the ports (`PORT` and `VITE_PORT`), the bind address (`HOST`), `JWT_SECRET` (required before HydroClaw is exposed beyond localhost), and `WORKSPACES_ROOT`. HydroClaw's own settings are kept in `~/.hydroclaw/`: the project list, model endpoints, user-level skills, sources, and the graph layer. See [docs/configuration.md](docs/configuration.md) and [docs/faq.md](docs/faq.md).

## Development

- Frontend: React and Vite (`src/`). Backend: Express (`server/`). MCP server: `core/src/mcp_server.ts`.
- Checks: `npm run typecheck`, `cd core && npx tsc --noEmit -p .`, and `node scripts/check-graph.mjs` (`--verify-refs` resolves DOIs on Crossref).
- [AGENTS.md](AGENTS.md) describes the layout and conventions for development.
- [CONTRIBUTING.md](CONTRIBUTING.md) describes how to propose a capability, dataset, or implementation.

## License

This repository contains components under the GNU General Public License v3.0 (GPL-3.0) and the GNU Affero General Public License v3.0 (AGPL-3.0). See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Acknowledgments

HydroClaw's web interface began as a fork of [Dr. Claw](https://github.com/OpenLAIR/dr-claw) and [Claude Code UI](https://github.com/siteboon/claudecodeui); see [NOTICE](NOTICE). The app uses libraries from the [HydroSuite Framework](https://github.com/uihilab/HydroSuite) and public research code, together with [React](https://react.dev/), [Vite](https://vitejs.dev/), [Tailwind CSS](https://tailwindcss.com/), [Leaflet](https://leafletjs.com/) with [OpenFreeMap](https://openfreemap.org/) tiles, and [CodeMirror](https://codemirror.net/).

## References
Erazo Ramirez, Carlos & Demir, Ibrahim. (2026) HydroClaw: A Method Hypergraph for Reproducible Hydrological Research with Language-Model Agents. EarthArxiv Preprint. https://doi.org/10.31223/X5NV7K
