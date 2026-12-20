# Planning ablation: what HydroClaw's typed method graph contributes

This folder holds a reproducible experiment that switches off, one at a time, the reasoning mechanisms of HydroClaw's planner. Every returned plan is then checked by an evaluator written independently of the planner. The question it answers is how much each part of the typed representation contributes to scientifically compatible plans, beyond the planner returning *a* plan. It needs no language-model inference.

## Configurations

Each configuration starts from the complete planner (P0); only P7 combines removals.

| Config | Mechanism switched off | Where it lives |
|---|---|---|
| P0 | none (released planner) | `server/utils/graph.js` |
| P1 | semantic roles: role matching, "no model output or masks where data are asked for", role inheritance through transforms | `matchPort`, `asData`/`isMask`, inheritance in `planGoal` |
| P2 | temporal resolution: time-step matching, no disaggregation, accepted time parameters | `matchPort`, `tooCoarse`, parameter enum check |
| P3 | spatial support matching | `matchPort` |
| P4 | variable binding: goal variables must be delivered, propagate upstream, and every placeholder bound | `matchPort`, `solveCap` |
| P5 | dataset coverage: data outside the study's area or period is avoided | `stepsForGoal` (`server/utils/planner.js`) |
| P7 | P1–P5 together; only the kind of data object (series, grid, table…) and port structure remain | |
| P6 | implementation-readiness weighting: run as the `unit` setting of the objective-weight sweep (`weights/unit.json`) | `costOf` |

P5 has no effect on goals planned in an empty study, because coverage needs a study area and period. It is measured on the controlled cases, which carry one.

## How it is built

- **`build_ablated.mjs`** generates `graph_ablated.mjs` from `server/utils/graph.js`. It copies the signature, matching and planning sections verbatim and wraps each mechanism in a flag. Every patch must match the source exactly once, so a change to `graph.js` that moves a mechanism fails the build. The copy also reports search expansions, and accepts objective weights for the sweep.
- **Equivalence gate:** `run_planning.mjs gate` requires the copy with every flag off to return plans identical to the released `planGoal` for every goal. Result files record the commit, the planner hash and whether the graph or planner had uncommitted changes.
- **`run_planning.mjs`** calls the planner with the arguments `stepsForGoal` passes in an empty study. It applies `stepsForGoal`'s coverage filter (switched off in P5), including its documented fallback: when only uncovered data reaches a goal, plan with it and warn. Goals are every capability in the graph, with the variables chosen by the rule used for the graph-wide evaluation: the first of a fixed list of variable sets that the released planner can plan.

## Independent evaluator

`evaluate_plan.py` (Python) does not import or port the planner's matching code. It reads the method-graph JSON and a plan's steps, re-derives the type every step delivers from its actual inputs, and checks every required input against its full declared signature. The rules it applies are written at the top of the file:
- **Roles:** an output without a role is observed data. An input without a role takes any role except masks and model output (simulated, prediction, tide), unless a step passes those on.
- **Time:** literal resolutions agree; aggregation never disaggregates; parameters left unset run with their defaults; a value without a time axis cannot be aggregated; a block statistic needs several values per block.
- **Space:** literal supports agree, and type variables bind consistently across ports.
- **Variables:** every variable a port names is delivered; placeholders bind; the goal's variables reach the goal step; extra columns are harmless.
- **Gaps:** a capability none of whose methods has an implementation.
- **Notes, not violations:** two behaviours the stated semantics allow but leave to judgment, attribute tables taken on trust and derived values passed to inputs that declare no role, are counted separately.

The evaluator checks plans against the *represented* constraints. Whether a represented-valid plan is scientifically appropriate needs expert judgment. `make_audit.py` draws 50 plans, stratified by configuration and verdict, into `audit_sample.md` for a hydrologist to label blind; `make_audit.py --score` reports agreement and Cohen's κ.

## Controlled cases

- **`cases/`** (development) and **`cases_heldout/`** (held out).
- Each type case offers a project file (registered data, cost 0, so a planner that accepts it always prefers it) that is wrong in exactly one represented property: role, time step, spatial support or variable.
  - **`alt`** keeps the catalog, so a compatible path exists.
  - **`nopath`** removes every catalog source, so the correct outcome is to refuse.
- **Coverage cases** (`make_coverage_cases.mjs`) put the study outside many datasets. Which datasets cover it is decided by a stated rule over the datasets' coverage text, independent of `coverage.js`. An `alt` case keeps the covering datasets; a `nopath` case removes them.
- Expected outcomes were written before the cases were run.
- The held-out cases were written after the development cases had exposed gaps in the released planner, and before any fix was run.
- Excluded by design: vertical datums, calendars and coordinate reference systems, which HydroClaw handles in implementations rather than in the type system.

## Reproducing

```powershell
node experiments/ablation/build_ablated.mjs
node experiments/ablation/run_planning.mjs goals          # goals.json
node experiments/ablation/run_planning.mjs gate           # must report 333/333 identical
# graph-wide: 4 shards in parallel (about 8 min each on a laptop)
node experiments/ablation/run_planning.mjs run --shard 0/4 --out experiments/ablation/results/<run>/graphwide_0of4.jsonl   # ... 1/4, 2/4, 3/4
node experiments/ablation/run_planning.mjs cases --out experiments/ablation/results/<run>/cases.jsonl
node experiments/ablation/run_planning.mjs cases --dir cases_heldout --out experiments/ablation/results/<run>/cases_heldout.jsonl
node experiments/ablation/run_planning.mjs sweep --shard 0/4 --out experiments/ablation/results/<run>/sweep                # ... objective weights
powershell -File experiments/ablation/evaluate_all.ps1    # evaluator + analyze.py for every run
python experiments/ablation/make_audit.py experiments/ablation/results/<run>
```

`analyze.py` writes `summary.json`, `table_graphwide.csv`, `table_cases.csv` and `fig_ablation.png/.pdf`. Paired comparisons against P0 on identical goals use:
- McNemar's exact test for valid planning success, with Holm adjustment over the six comparisons;
- paired bootstrap 95% intervals over goals;
- Wilcoxon signed-rank tests for search expansions.

## Runs in `results/`

- **`baseline/`**: the released code at commit `352bcb4`, judged against its own graph (`graph_snapshot/`).
- **`fixed/`**: the same commit with the corrections below, which the development cases motivated.

| | Released (`352bcb4`) | Corrected |
|---|---|---|
| Goals planned by P0 | 330 / 333 | 331 / 333 |
| P0 valid plans (evaluator) | 319 (95.8%) | 331 (99.4%) |
| Valid plans P1 / P2 / P3 / P4 / P7 | 88.6 / 70.6 / 84.7 / 44.4 / 35.1% | 89.5 / 71.8 / 85.9 / 44.7 / 35.1% |
| P0 median search expansions | 2,587 | 1,178 |
| Development cases correct, P0 / P7 | 26 / 0 of 34 | 34 / 0 of 34 |
| Held-out cases correct, P0 / P7 | 6 / 0 of 10 | 10 / 0 of 10 |

## Corrections to HydroClaw motivated by the development cases

1. **Project files follow the same rules as catalog data.** No model output or masks where data are asked for. (`graph.js`, registered producers.)
2. **A time parameter left unset takes its declared default**, so the no-disaggregation guard sees the resolution that will run. Previously, block minima with an open block, followed by a low-pass filter, could turn daily data into hourly input for harmonic analysis.
3. **A block statistic needs input finer than its block, and a time-less value cannot be aggregated to a time step.** This closes "annual maxima" of annual totals, and resampling a change signal to daily flows.
4. **Model output answers a goal that names no role from no producer.** Previously only data sources were excluded, so simulated sewer-model flows could become "annual peaks" through block maxima.
5. **Astronomical tide predictions have their own role, `tide`,** distinct from statistical forecasts. Previously an ARIMA forecast could stand in for tide predictions in skew surge.
6. **Machine-readable extents for datasets whose coverage text the coverage check could not parse.** These are the Bellinge SWMM model (Odense), CDEC snow sensors and the Hugonnet glacier rates. The EPA SWMM example models were marked as serving no real study area.
7. **The search budget was raised from 4,000 to 16,000 subgoal expansions.** As the graph grew to 333 capabilities, three multi-input goals exhausted the old budget although each input was reachable.

Two goals remain unplanned after the corrections:
- `snow.energy_balance` is unreachable from registered data, as the connectivity check reports.
- `waterquality.cq.hysteresis` has no observed path to sub-daily discharge in the graph. Before the corrections it was reached only through simulated flows.
