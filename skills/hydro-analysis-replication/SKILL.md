---
name: hydro-analysis-replication
description: Reproduce a published or earlier analysis, then transfer it to a new basin, period or dataset through recipes, registered data and induced skills.
---

# Analysis Replication and Transfer

Replication runs through the plan, not through adapted scripts: an adapted script run in a shell bypasses provenance, so every step is a plan step or an induced skill. The original is reproduced first, then the same plan runs on the new target, and both are recorded.

## Steps
1. **Identify the original.**
   - A HydroClaw study: its plan and run records (`get_study` in that project). Save it with `hydro save_recipe` (`layer: user`) so another project can load it; `hydro list_recipes` shows what exists.
   - A paper or external code: `hydro register_source` (`url` of the repository, `path` of a local folder, `package`, or a HydroApps `hydroapp` slug) → `retrieve_methods` for each capability the analysis uses → `register_skills` with the chosen candidate's entry.
2. **Reproduce before transferring.** Transferring an analysis that was never reproduced turns an implementation error into a regional finding. Record the published values with `hydro set_references` (`{id, label, value, units, source, rel or abs}`) and run `hydro validate_skill` on the original data. Proceed only when the values match within the stated tolerance; the manuscript's appendix (Reproduction of Published Values) reports the comparison.
3. **Register the target data.** `hydro register_dataset` with a variable mapping to canonical names and units (`{precipitation: {var: "tp", units: "m", toUnits: "mm"}}`). Data is read in place. File variable names are in each dataset's notes; GFS (not a graph dataset) uses `APCP` (kg m-2), `TMP` (K), `RH`, `UGRD`, `VGRD` and `SOILW`. When a name is not listed, take it from the file's metadata through `register_dataset`, not from guesswork, and confirm it with the user.
4. **Scope the target.** `set_scope` with the new study area, period, datasets and roles. Check that the target covers the original's variables, resolution and season definitions.
5. **Plan with the same methods.** `plan_study` with the saved `recipe_id` (or the original `goal`), and `overrides` pinning each step to the original method or skill. Use `forEach` over basins or datasets for multi-target transfers. Show the user what changed: area, period, dataset, resolution, parameters.
6. **Run and compare.** `run_plan`; report original and target results side by side and record each adaptation with `hydro record_decision`.
7. **Keep it.** `promote_skill` for validated induced skills; `save_recipe` for the transferred plan.

## Checks
- Record length: read the assumption diagnostics the planner adds for the target before comparing.
- Resolution: a coarser target grid changes extremes and wet-day statistics; put both on one grid (`transform.regrid`) or report the difference as part of the result.
- Conventions: water year versus calendar year, day boundary (UTC or local), accumulation versus rate, and units must match the original; GFS forecast steps are not daily totals until aggregated on the right day boundary.
- Spatial coverage: the target domain must contain the whole original domain or the comparison is restricted to the overlap and said so.

## Reporting
- Reproduction table: published value, reproduced value, difference, tolerance, pass or fail.
- Transfer table: original and target results for the same metrics, with dataset, period and resolution.
- A list of adaptations with their reasons (from `record_decision`).

## Pitfalls
- Changing two things at once (dataset and period) leaves the difference unattributable; change one at a time when the question is attribution.
