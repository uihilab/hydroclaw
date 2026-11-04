# Changelog

## Unreleased

- Method graph (`compute/graph`): typed data signatures, capabilities as hyperedges, methods with implementations and validation sources, datasets, assumptions with diagnostics; seven domains (250 capabilities, 468 methods, 748 implementations, 88 datasets). Goal planning by hyperpath search, connectivity and lint (`scripts/check-graph.mjs`), DOI verification against Crossref.
- W3C PROV export of run records (`server/utils/prov.js`); `describe_capability` and `trace_output` MCP tools; `plan_study` accepts a goal.
- Benchmark: method-coverage experiment (42 fixtures across all domains, `experiments/prepare_coverage.py`) alongside the workflow-fidelity workflows.
- Single-user local sessions: no sign-in page on this machine.

## 2026-10-06

- Run capabilities in Python, R and Node runtimes with private environments; dynamic plan subgraphs; library upgrades.
- Study scaffold (scope, plan, study state, derived tasks), multi-runtime tools, repository cleanup.

## 2026-09-04

- First HydroClaw codebase (see NOTICE for the upstream projects).
