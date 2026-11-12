---
name: hydro-paper-reviewer
description: Review manuscript.qmd for completeness, citation integrity and claims backed by run records; writes Reporting/paper/review_result.json. Use after assembly.
---

# Hydrology Manuscript Review

A reviewer, not a writer: read the manuscript and the project's records, report findings, and never edit the manuscript or re-run compute to check a result. A claim with no record behind it is a finding.

## Inputs
- `Reporting/paper/manuscript.qmd` and `Reporting/paper/references.bib` (from `hydro-assemble-manuscript`).
- `get_study`: plan steps, assumption checks with pass or fail per step, decisions, open slots.
- Run records in `.hydroclaw/runs/` (method, parameters, references, results) and claim files in `Simulation/analysis/claims/` (`{skillId, ranAt, claimResult}`). `hydro trace_output` gives the runs behind a figure or table.
- Each capability's Reporting and Pitfalls: `hydro describe_capability` with its id.

## Steps
1. **Locate.** If `manuscript.qmd` is missing, write `review_result.json` with `overallReady: false` and a note to run `hydro-assemble-manuscript`. Do not review a manuscript that does not exist.
2. **Sections.** Check Abstract, Introduction, Study Area and Data, Methods, Results, Discussion, Conclusions, Data Availability, Software and Code Availability, and References. A heading with no content, or a slot still holding its `*[` placeholder, counts as absent.
3. **Citations.** Every `[@Key]` resolves in `references.bib`, and every entry is cited. Keys from `compute/references.bib` are verified. Any other entry must pass the test in hydro-paper-writing step 4; flag what cannot be confirmed. Check that each cited paper supports the sentence it is attached to when its abstract is available.
4. **Numbers.** Each number in the abstract, discussion and conclusions must match the Results section or a run record in value, units, period and site; rounding (e.g. 0.81 vs 0.8) is acceptable. List mismatches with both values.
5. **Claims.** Match each qualitative claim to the claim check or run behind it; the capability's Reporting names the claim check a wording needs, and "no trend" needs the trend run. A claim contradicted by a failed check, or with no check or run, is unbacked.
6. **Assumptions and methods.** Failed or missing assumption diagnostics (stationarity, independence, record length, goodness of fit) must be stated as limitations. Methods from `run_method` or induced skills that are not validated must be disclosed as such. Statistical wording needs the test, p-value or interval behind it ("increased by 4.1 % per decade (Hamed–Rao MK, p = 0.03)", not "increased significantly"). Check each run's text against its capability's Reporting and Pitfalls.
7. **Write** `Reporting/paper/review_result.json`.

## Output fields
Read by the Evaluation tab and by `get_study`:
- `reviewedAt` (ISO time), `manuscriptPath`, `summary` (one sentence).
- `sections`: `[{name, present}]`.
- `citationIssues`: `[{citation, issue}]`.
- `claimsBacked`: `{checked, backed, unbacked: [{claim, reason}]}` (number mismatches go here with both values in `reason`).
- `issues`: list of fixes, most important first, each naming the section and the action.
- `overallReady`: true only when every section is present, there are no citation issues, every claim is backed, and every failed check is acknowledged.
- `notes`: one short paragraph for the author.

## Rules
- Read the manuscript, claim files and run records before asking the user anything; report everything in one pass.
- Quote the manuscript text you flag (short excerpts) so the writer can find it.
- After the writer fixes the slots and re-assembles, review again from step 2.

## Pitfalls
- Results numbers are generated from runs; a mismatch there means the manuscript is stale. Ask for re-assembly rather than flagging the run.
- A passing claim check for one site or period does not back a statement about all sites or periods.
- Well-formatted BibTeX is not evidence that a paper exists.
