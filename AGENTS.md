# AGENTS.md — developing HydroClaw

This file is for any coding agent (Claude Code, Codex, Antigravity, Cursor) working **on** HydroClaw. The instructions agents get **inside research projects** are the templates in `server/templates/` (CLAUDE.md, AGENTS.md, GEMINI.md, cursor-project.md); edit those, not this file, to change agent behavior in projects.

## What HydroClaw is

A scaffold between language-model agents (Claude, Codex, Gemini via MCP) and hydrological compute tools. The model plans and explains; the scaffold computes, records provenance, and assembles reporting.

- **Frontend:** React/Vite (`src/`). Study view: `src/components/study/StudyView.tsx` (Analysis tab).
- **Backend:** Express (`server/`). Planning API `server/routes/hydro-plan.js`; executors `server/routes/hydro-fetch.js` (single skill, SSE) and `server/routes/hydro-swarm.js` (pipelines).
- **Core utilities (`server/utils/`):** `skillRunner.js` (manifests, runtimes, package provisioning, provenance), `capabilities.js` (capability index and ranking), `planner.js` (recipes → plans), `scope.js`, `study.js` (study state, derived tasks.json), `infra.js` (what this machine can run).
- **MCP server:** `core/src/mcp_server.ts` + `core/src/HydroClient.ts`.
- **Method graph:** `compute/graph/` (spec in its README): variables, typed capabilities (hyperedges between data-type signatures `kind<time,space>[vars]:role`), methods with package implementations and validation sources, datasets, assumptions with diagnostics, references; one file per domain plus `glue.json`. Engine `server/utils/graph.js` (matching, goal planning by hyperpath search, connectivity, lint); provenance graph `server/utils/prov.js`. Check with `node scripts/check-graph.mjs` (`--verify-refs` resolves DOIs on Crossref, `--write-bib` adds verified entries to `compute/references.bib`).
- **Compute skills:** `compute/skills/<id>/skill.json` + entrypoint (Python, R or Node). Shared I/O helpers in `compute/skills/_shared/`. Capabilities `compute/capabilities.json`, established-package catalog `compute/methods/catalog.json`, recipes `compute/recipes/`, citations `compute/references.bib`.
- **Agent skills (markdown):** `skills/`, linked into each project.
- **Validation data:** `validation/` (reference datasets; `validation/.venv` holds reference packages and is never used at run time).

## Conventions

- Skills read inputs from `SKILL_PARAM_<KEY>` env vars and print JSON lines; the last line is `{"type": "complete" | "error", ...}`. Fail loudly on missing columns or zero valid rows.
- Every skill manifest declares `capabilities`, `method`, `references` (keys in `compute/references.bib`), `methodsText`, and `validation` when it has been checked against a reference implementation. Never cite a reference that isn't verified.
- Runtimes use private environments: `compute/.venv` (Python, `scripts/setup-python-env.js`) and `compute/.Rlib` (R, `scripts/setup-r-env.js`). Never install into the user's global environments.
- HydroClaw's install folder must never be scaffolded as a research project (`isHydroclawInstallPath` in `server/projects.js`). Projects live under the workspaces root (default `~/HydroClaw`).
- Keep agent-facing tool output compact; token cost is a design constraint.

## Checks

- `npm run typecheck` (frontend), `cd core && npx tsc --noEmit -p .` (MCP server), `node --check <file>` for server modules.
- Prefer static checks while building; run skills or pipelines only for a short final verification.
