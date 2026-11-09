<div align="center">
  <img src="public/hydroclaw-logo.svg" alt="HydroClaw" width="128" height="128">
  <h1>HydroClaw</h1>
  <p><strong>Water research, computed and recorded.</strong></p>
</div>

HydroClaw sits between language-model agents and hydrological compute tools. The agent scopes the question, chooses methods and explains results; HydroClaw fetches the data, runs established and validated methods in private environments, records the provenance of every number, and assembles the manuscript from the run records.

![The study page: questions with the state of their plans and runs, the next step, token use against the study's budget, and the agent docked beside the study.](docs/images/study.png)

## How a study works

A study is the work behind one paper: its questions, the places it covers (one study area or several domains) and their periods. Its folder (under `~/HydroClaw` by default) holds the data, the run records and the manuscript. The Study page takes it through five stages:

1. **Scope.** Pick a USGS gage, a point or a region on the map, and the period. The scope drives data selection and planning.
2. **Data.** Open datasets that cover the scope are listed with their access needs; files you already have are registered in place.
3. **Analysis.** A plan is built over the method graph: data, transforms, the analysis method, and the diagnostics that test its assumptions. Each step lists alternative implementations. Run the plan in one call; steps are cached.
4. **Results.** Tables, figures and assumption checks, each traced to its run record in `.hydroclaw/runs/`.
5. **Manuscript.** `Reporting/paper/manuscript.qmd` is written from the run records (study area, data, methods with parameters and references, results, data and software availability). The agent writes only the narrative sections.

![The plan of one question: datasets on the left, methods from the method graph in the middle, figures and checks on the right.](docs/images/plan.png)

![Figures that compare the places of a study on shared axes, drawn by a skill from the recipe's figure specifications, with the study map and data coverage.](docs/images/comparison.png)

The agent is docked beside the study and is asked only when you choose to. It works through the `hydroclaw` MCP tools (`get_study`, `find_tools`, `set_scope`, `plan_study`, `run_plan`, and `hydro` for the rest), never through ad-hoc scripts.

## The method graph

Everything HydroClaw can plan with is data in `compute/graph/`: variables, typed capabilities (hyperedges between data types such as `series<daily,point>[discharge]`), methods with their procedures, implementations in established packages, validation cases and references, datasets with access and coverage, and assumptions linked to the diagnostics that test them. Planning is a hyperpath search over this graph. When a method has no implementation, the agent registers the code that implements it (a paper's repository, a package, a local folder), HydroClaw indexes it and wraps the function as a skill, and the skill is checked against published values. Until it passes, plans can use it but rank it below validated tools and mark it "Induced, not yet validated". See [compute/graph/README.md](compute/graph/README.md).

![The Methods page: one capability of the method graph with the datasets and transforms that feed it, and the assumption checks and analyses that use it.](docs/images/method-graph.png)

Compute skills (`compute/skills/<id>/`) wrap validated implementations in Python, R or Node. Agent skills (`skills/hydro-*/SKILL.md`) are short procedures the agent reads for data access, analysis choices, figures and writing; each names the graph capabilities it routes to.

## Example study

[examples/gulf-compound-flooding](examples/gulf-compound-flooding) holds a complete study: storm-surge extremes and their dependence on river discharge at Galveston, Pensacola and Apalachicola bays, 1990–2023. It was run twice, by Codex and by Antigravity under the same requests, and each instance keeps its plans, scripts, tables, figures, provenance records and token use. The data are not included; each dataset record holds its request, so running the plans retrieves them again. The study is the case study of the HydroClaw paper.

[examples/beaverdam-flood-inundation](examples/beaverdam-flood-inundation) holds a 2-D flood simulation: the flood of 16 May 2014 on Beaverdam Creek, Virginia, forced by the 15-minute record at USGS gage 01643880 on the USGS 3DEP DEM, with FluxCell's shallow-water solver on the GPU and two roughness cases. Codex planned it from one request that named the data but not the method.

## Agents

Settings → Agent lists the providers:

- **Signed-in assistants:** Claude Code, Codex, Antigravity (Gemini).
- **Your endpoint or key:** an OpenAI API key, or any job or OpenAI-compatible endpoint (for example a lab-hosted model); HydroClaw runs the agent loop itself.
- **On this machine:** Ollama, LM Studio.
- **API key in `.env`:** Groq, Together AI, Mistral, Fireworks.

Settings → Environment shows what this machine can run (Python, R, Node, Docker, Quarto, TeX) and which data credentials exist. HydroClaw checks that credentials exist; it never asks for, reads or stores them.

## Quick start

Requirements: [Node.js](https://nodejs.org/) 20 or later (22 LTS recommended), Python 3.10 or later, and optionally R, Docker and Quarto.

```bash
git clone https://github.com/uihilab/hydroclaw.git
cd hydroclaw
npm install
cp .env.example .env
node scripts/setup-python-env.js
npm run dev
```

Open `http://localhost:5200` (or the port set in `.env`). R methods need `node scripts/setup-r-env.js` once R is installed. Packages install into `compute/.venv` and `compute/.Rlib`, never into your global environments.

## Documentation

The documentation is published at <https://uihilab.github.io/hydroclaw/> from `docs/` (built with MkDocs by `.github/workflows/docs.yml`). The user guide is also on the Docs page of the app: getting started, studies, the method graph, adding a capability, data, agents, and tips. Agent CLIs (Claude Code, Codex, Antigravity, Cursor) are checked for updates and retirements in Settings → Agents. Google retired Gemini CLI for individual accounts in June 2026; HydroClaw runs Antigravity CLI (`agy`) for the Gemini provider when it is installed.

## Configuration

`.env` holds the ports (`PORT`, `VITE_PORT`), the bind address (`HOST`), `JWT_SECRET` (required before exposing HydroClaw beyond localhost) and `WORKSPACES_ROOT`. HydroClaw's own settings live in `~/.hydroclaw/`: the study list, model endpoints, user-level skills, sources and graph layer. See [docs/configuration.md](docs/configuration.md) and [docs/faq.md](docs/faq.md).

## Development

- Frontend: React and Vite (`src/`). Backend: Express (`server/`). MCP server: `core/src/mcp_server.ts`.
- Checks: `npm run typecheck`, `cd core && npx tsc --noEmit -p .`, `node scripts/check-graph.mjs` (`--verify-refs` resolves DOIs on Crossref).
- [AGENTS.md](AGENTS.md) describes the layout and conventions for working on HydroClaw.
- [CONTRIBUTING.md](CONTRIBUTING.md) explains how to propose a capability, dataset or implementation.

## License

This repository contains components under the GNU General Public License v3.0 (GPL-3.0) and the GNU Affero General Public License v3.0 (AGPL-3.0). See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Acknowledgments

HydroClaw's web interface began as a fork of [Dr. Claw](https://github.com/OpenLAIR/dr-claw) and [Claude Code UI](https://github.com/siteboon/claudecodeui); see [NOTICE](NOTICE). The app works using libraries from the [HydroSuite Framework](https://github.com/uihilab/HydroSuite) and public research code. It uses [React](https://react.dev/), [Vite](https://vitejs.dev/), [Tailwind CSS](https://tailwindcss.com/), [Leaflet](https://leafletjs.com/) with [OpenFreeMap](https://openfreemap.org/) tiles, and [CodeMirror](https://codemirror.net/).
