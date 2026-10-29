# HydroClaw readiness audit

This read-only review was run through HydroClaw's Codex provider integration on 2026-10-20. The repository typecheck passed during the review. The Playwright suite was not run as part of the audit.

## What is already working

- Three hydrology recipes feed an inspectable, capability-based planner and Study UI.
- Compute skills have runtime preflight, private Python/R environments, caching, timeouts, output streaming, and run provenance.
- Swarm runs support dependencies, parallel tasks, persisted status, and cache reuse.
- Run records capture skill and entrypoint versions, repository commit, runtime, input/output fingerprints, parameters, and results.
- Claude, Codex, Gemini, Cursor, MCP, and a restricted custom-provider agent path are present.
- Prompt skills can be edited/imported, and compute skills can be induced, validated, and promoted.

## Gaps, in priority order

### P0 — Make installation and packaging reproducible

The root package depends on `sciwrid-toolkit` through a sibling `file:../WebParsing/webparsers` path. A clean clone does not contain that sibling. The npm package allowlist also omits `compute/`, `core/`, and `skills/`, even though the server and MCP registration load those directories. Clean-clone installation and published-package distribution are therefore not reliable for the hydrology features.

**Next:** remove or publish the sibling dependency, include the runtime assets the server needs, and verify both a clean clone and the packed npm artifact.

### P0 — Fail closed on scientific validation

Some claim checks pass when the evidence field is missing (`record_gt_10yr`, `record_gt_30yr`, `bfi_in_range`, `no_negative_flow`). `gap_fraction_lt_05` uses a 0.5 threshold rather than 0.05. Several recipe checks have no evaluator. Failed or unevaluable required checks do not reliably prevent the task/swarm from becoming `complete`, which can make downstream outputs appear validated when they are not.

**Next:** make missing evidence fail, correct the threshold, implement or remove every declared check, and prevent manuscript readiness when required checks fail.

### P1 — Enforce scope confirmation

The Study UI and workflow guide present scope confirmation as a prerequisite. The planner records the confirmation flag but does not require it, and `/api/hydro-plan/run` can launch a ready plan without checking it.

**Next:** enforce the approval at the run boundary (and make draft-plan behavior explicit), including for agent/MCP calls.

### P1 — Make cancellation and restart behavior real

Persisted runs are marked interrupted after a server restart without a recovery path. The swarm delete route changes status and broadcasts cancellation but does not retain/terminate running child processes, so work can continue after the UI reports cancellation.

**Next:** track child process handles, terminate them on cancellation, and add resumable checkpoints or a clear recovery action after restart.

### P1 — Unify the editable skill experience

The Skills dashboard manages Markdown prompt skills. Executable hydrology skills live under `compute/skills` and project/global HydroClaw directories, and induced skills are exposed through Study/MCP instead. Users cannot manage, preflight, run, validate, or inspect provenance for the executable skills from the main Skills experience.

**Next:** bring manifests, dependencies, run/validation controls, and provenance into one skill library, while retaining distinct prompt and compute skill types.

### P1 — Remove or implement the empty knowledge graph

The knowledge graph route currently returns empty nodes and edges.

**Next:** derive it from datasets, sources, decisions, plans, runs, outputs, and citations, or hide the surface until it has meaningful content.

### P2 — Improve reproducibility and test coverage

Provenance captures useful input fingerprints but not a complete dependency lock, package versions, or remote-data response versions/checksums. The available new hydrology smoke test uses a synthetic Node skill rather than a real recipe/data/analysis path. Provider, MCP, cancellation, restart, cache invalidation, and API path-boundary behavior need contract coverage.

**Next:** record dependency and remote-data versions, then add deterministic fixtures for recipes, skills, provider/MCP contracts, cancellation, restart, and cache behavior.

### P2 — Align provider configuration with deployment boundaries

The custom endpoint configuration is host-global (`~/.hydroclaw/endpoints.json`), which does not fit shared or multi-user deployments. Cursor support exists in code while parts of the README still describe it as forthcoming.

**Next:** define per-user/project/host endpoint ownership and update docs to match implemented provider support.

The Codex-backed audit also found an account-specific model mismatch: this environment rejected HydroClaw's configured `gpt-6-astra` default, while `gpt-5.6-terra` completed the same read-only review. The current resolver trusts the static model list and does not recover from a model rejected by the signed-in account.

**Next:** verify model availability through the actual Codex runtime and handle unsupported-model failures with a user-visible recovery path.

## Brand and compatibility notes

- Current documentation and public UI should use HydroClaw branding. Package metadata should point to `https://github.com/uihilab/hydroclaw`.
- New workspaces default to `~/HydroClaw`; the workspace roots and browser storage keys of the original interface are no longer read.
- Keep `LICENSE` and `NOTICE` copyright and upstream-license attributions intact. They describe the code's provenance and license obligations, rather than current product branding.
- Historical changelog entries, archived beta agreements, and provenance disclosures should not be silently rewritten as if they were authored for HydroClaw.
- Keep old workspace roots, browser-storage keys, and workflow fields readable during migration. Replace user-facing labels and defaults without breaking existing projects.

## Audit boundary

This review inspected repository code and documentation through the app's Codex integration. It did not exercise remote providers, fetch live hydrology data, install the package from a clean environment, or run the full browser test suite. The findings are a code review, not scientific validation of a study result.
