---
name: hydro-paper-writing
description: Write the narrative slots (abstract, introduction, discussion, conclusions) of the assembled manuscript.qmd with verified citations; use at the manuscript stage.
---

# Hydrology Manuscript Writing

HydroClaw writes the factual sections of the paper from the run records. The agent writes only the narrative slots and the citations that support them.

## Steps
1. **Check the stage.** `get_study` must show completed runs. If `Reporting/paper/manuscript.qmd` does not exist, run `hydro run_hydro_skill` with `skill_id: "hydro-assemble-manuscript"` and `params {title, authors, journal}` (`journal`: `generic`, `agu` for WRR and GRL, `copernicus` for HESS and NHESS).
2. **Read what was assembled.** The skill writes Study Area and Data, Methods (each run's methods text and parameters, with citations), Results (tables, key numbers, figures), Data Availability, Software and Code Availability, and `references.bib`. Read the Results section and the decisions in `get_study`; do not re-read run records unless a number is missing.
3. **Write the slots.** Replace the placeholder (it starts with `*[`) between `<!-- SLOT:name -->` and `<!-- /SLOT:name -->` for `abstract`, `introduction`, `discussion` and `conclusions`. Leave the markers in place; slot text survives re-assembly.
4. **Cite.** Use `[@Key]` or `@Key`. Keys in `compute/references.bib` are pulled in automatically. For any other paper, verify it first (DOI resolves; authors, year and title match; see inno-reference-audit), then add the BibTeX entry to `Reporting/paper/references.bib`. Never cite a paper you have not verified.
5. **Re-assemble.** Run `hydro-assemble-manuscript` again. The result must show empty `unresolved_citations` and `slots_to_write`, and the claim checks `all_citations_resolved`, `has_results` and `narrative_complete` must pass.
6. **Review.** Follow hydro-paper-reviewer.

## What each slot contains
| Slot | Content | Length |
|---|---|---|
| Abstract (write last) | Context, gap, objective, area, data and period, method, two or three key numbers with units, implication | 150–250 words; check the journal limit |
| Introduction | Why the process or region matters; prior work grouped by sub-topic with citations; the specific gap; numbered objectives | 600–1000 words |
| Discussion | Results compared with prior studies (with their numbers); physical mechanisms; limitations, including any failed assumption check; implications for practice | 800–1200 words |
| Conclusions | Numbered findings, one per objective, each with its number; one sentence on future work | 300–500 words |

## Checks
- Every number in a slot appears in the Results section or a run record. Quote it with the same units and rounding.
- Limitations name the assumption diagnostics that failed or were not run (stationarity, independence, record length, goodness of fit) as reported in the plan.
- Statistical language matches the test: "increased by 4.1 % per decade (Hamed–Rao MK, p = 0.03)" rather than "increased significantly".
- Datasets carry their citation keys: ERA5 `Hersbach2020`, CHIRPS `Funk2015`, PRISM `Daly2008`, AORC `Fall2023`, USGS NWIS `USGS_NWIS`. Methods carry theirs, e.g. SPI `McKee1993`, NSE `NashSutcliffe1970`, KGE `Gupta2009`.

## Rules
- Do not edit the generated sections. If Methods or Results are wrong, fix the cause (re-run the step, `record_decision`, update the scope) and re-assemble.
- Figures come from `Figures/` through the assembler; do not copy or rename them by hand.
- Style: past tense for what was done and found, present tense for established knowledge; serial commas; numbers with units and uncertainty; no filler adjectives.
- Write one section at a time, in the order the user asks (default: introduction, discussion, conclusions, abstract last). After each, stop and say in two or three lines what you wrote and what you are unsure about; the user reviews it in Study → Manuscript before you go on.
- The user's notes are in `Reporting/paper/notes.json` (`target` is a section id or `fig:<id>`). Address the open notes on the section or figure you were asked about, set each one's `status` to `addressed` with a one-line `reply`, and change nothing else. A figure is regenerated under the same file name.
- The user may edit a slot directly; keep their wording unless a note asks you to change it.

## Pitfalls
- Introductions that cite review papers only, without the studies that define the gap.
- Discussion that repeats Results instead of interpreting them.
- Abstract numbers that drift from the Results after a re-run; rewrite the abstract after every re-assembly that changes results.
- Placeholder text left in a slot keeps `narrative_complete` false.
