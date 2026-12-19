---
name: hydro-study-readiness
description: Decide whether a study's analysis is enough for a manuscript, only for a technical report, or still a partial result, and close the gaps that keep it from the next level. Use when the results are in and before assembling the manuscript, when get_study's readiness is not "manuscript", or when the user asks whether the study is complete.
---

# Study readiness

A study is a paper only when its analysis supports one. `check_readiness` judges that from the study's records and the method graph and returns, per question, a level and the gaps behind it. Your job is to close the gaps you can, report the rest plainly, and never let the manuscript claim more than the analysis supports.

## Levels

- **manuscript**: every question is answered from its plan, each result has what its capability's reporting requires, its assumptions were checked, its method is validated, a replication is compared with the published results, and each result has a figure.
- **report**: the results stand, but something a paper would need is missing (uncertainty, an assumption check, validation, a comparison, a figure). The assembler labels the document a technical report and lists the gaps at its top.
- **partial**: a question is not answered from its plan (steps failed or never ran, places in scope not covered, or results made by runs outside the plan). The document is labelled partial results.

## Procedure

1. Run `check_readiness`. Read every gap; each has `check`, `blocks` (the level it holds the study at), `what` and `fix`.
2. Close the gaps in this order, each through the plan so the study re-runs end to end:
   - **answered**: fix failing steps with `plan_study` edits and run the plan again. Move work you did with ad-hoc runs (`run_method`, `run_hydro_skill`) into the plan (`plan_study` edits add); results outside the plan do not count.
   - **assumptions**: every plan (goal, recipe or your own steps) includes the graph's checks for each analysis step's assumptions, fanned out like the step (`check_<assumption>_<step>`). A check left out for want of a script is listed in the plan's warnings and script briefs: write that one script (it serves every place) and re-plan. If you removed a check, add it back. A failed diagnostic is a finding: record it with `record_decision` and say how it limits the result.
   - **figures**: every analysis step gets its result figure (`fig_<step>`) unless a figure step already draws it; run the plan so it is made.
   - **compared**: in a replication, register the published values (`register_dataset`, role reference) and add a comparison step.
   - **reported** and **validated**: these depend on the method. If no available method computes the missing quantity (for example confidence limits) or has a recorded validation, do not invent one or write an unchecked script to fill it: tell the user which method lacks it, and the study stays a report until HydroClaw's method supports it.
3. Run `check_readiness` again after each run of the plan.
4. Tell the user the level, the gaps you closed, and each gap that remains with why. Assemble the manuscript only at level manuscript, or as a report or partial results when the user asks for one.

## Writing on a study that is not ready

When the study is a report or partial results, the facts sheet starts with a Readiness section. Every section you write must respect it: state the missing uncertainty, the unchecked assumptions or the uncovered places as limitations, and do not write conclusions the gaps would undermine (for example, no statement that estimates are precise when no uncertainty was computed).
