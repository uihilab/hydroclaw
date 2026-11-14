---
name: hydro-paper-writing
description: Write a study's manuscript section by section from its facts sheet and run records, as a full research article (about 10,000 words by default) with APA 7 citations. The agent drafts Study area and data, Methods and Results; the abstract, introduction, discussion and conclusions only when the user asks. Use at the Manuscript stage, or to draft, revise or answer notes on a section.
---

# Writing the manuscript

The paper is written from evidence. The assembler gathers what the run records say into a facts sheet (`Reporting/paper/facts.md`). You turn those facts into a journal article one section at a time, and the author approves each section on Study → Manuscript. Writing never computes anything. When a fact is wrong or missing, fix the analysis (re-run the step, `record_decision`), then re-assemble.

## Who writes what

| Section | Slot | Written by | Facts |
|---|---|---|---|
| Study area and data | `data` | you, when asked; the author approves | `get_facts {section: "data"}` |
| Methods | `methods` | you, when asked; the author approves | `get_facts {section: "methods"}` |
| Results | `results` | you, when asked; the author approves | `get_facts {section: "results", question}` |
| Introduction, Discussion, Conclusions, Abstract | `introduction`, `discussion`, `conclusions`, `abstract` | the author; you only when the user asks | `get_facts {section: "all"}`, the approved sections, verified literature |
| Data availability, Software and code availability, Reproduction appendix, References | none | the assembler | never edit these |

## Procedure

1. **Orient.** Call `get_study`. Every question you report needs a finished run. If `manuscript` is null, assemble with `hydro run_hydro_skill {skill_id: "hydro-assemble-manuscript", params: {title, authors, journal, target_words}}`. `journal` is `generic`, `agu` or `copernicus`, and `target_words` defaults to 10000. Assembly rewrites the facts sheet and keeps the text of every slot.
2. **Read only what the section needs.** `get_facts` returns that section's facts: the study's units, period and length target; the places, datasets, methods, decisions, software or results; and the citation keys with their APA 7 forms. Leave run records and scripts unopened unless a fact you need is missing, and say so rather than guess.
3. **Plan before writing.** Read the section's guide in `references/sections.md`. Write a private paragraph plan: one line per paragraph with its point, its facts and its keys. Plan enough paragraphs to reach the section's word target from substance (see Length).
4. **Write** under the rules in `references/writing-rules.md`. They decide whether the text reads as a researcher's paper or as generated text. Cite as `references/citations.md` describes.
5. **Check before saving.** Run the section's self-check, then read the text once against the writing rules' checklist.
6. **Save** with `hydro write_section {section, text}`. The reply gives `numbersNotInRecords` and the section's words against its target. Each listed number is either a conversion or rounding you can justify, or an error to fix before you stop.
7. **Stop and report** in three lines at most: what the section covers, its length against the target, and what you are unsure of (a missing fact, an emphasis to confirm, a reference you could not verify). Wait for the author's approval before starting the next section.
8. **When every section is approved,** re-assemble and follow `hydro-paper-reviewer`.

## Length

A research article in this setting runs to about 10,000 words of main text, from abstract to conclusions, without references, tables or captions. The facts sheet's Study part lists the target for each section, scaled from `target_words`. A journal limit (`references/journals.md`) overrides the target. The target is reached with substance: the reasoning behind each choice, each assumption and how it was checked, the evidence for each finding, and comparisons across places, periods, methods and questions. Padding never fills it. When the facts cannot support the target, stop short and give the reason in your report.

## Methods developed in the study

A method with no reference in the facts (origin "developed for this study") belongs in Methods like any other method. Describe it in full: what it computes and why the study needed it, its inputs, its steps or equations, its parameters with their values, its outputs, and how it was checked. It needs no citation. Cite the established components it builds on when the facts give their keys. A method implemented for the study but not yet validated against published values is described as such.

## Author's notes

The author's notes are in `Reporting/paper/notes.json`. A note's `target` is a section id or `fig:<id>`. When asked to address them, change only the targeted section, or regenerate only the targeted figure under the same file name. Then set each note's `status` to `addressed` with a one-line `reply` saying what changed. If a note conflicts with the facts, leave its status `open` and give the reason in `reply`. Keep the author's own wording unless a note asks you to change it.

## Hard rules

- Every number comes from the facts. A trend, difference, fit or significance needs the test or check that backs it (`hydro describe_capability` names it in the capability's Reporting).
- Cite only verified works, through their keys. The paper is formatted in APA 7 from the keys; never type a citation or a reference by hand.
- Science sections never mention HydroClaw, the agent, scripts, run records, step ids or file paths. The availability sections carry provenance.
- Report failed or missing assumption checks, unvalidated methods and data gaps.
- Edit only the section you were asked for. Generated sections, the YAML header and the slot markers stay untouched.

## Files

- `references/sections.md`: purpose, structure, contents and self-check of every section, for any kind of study.
- `references/writing-rules.md`: how the prose must read (no repetition, direct statements, banned constructions), plus numbers, statistics, figures and tables.
- `references/citations.md`: APA 7 citations through keys, what counts as verified, and adding a reference.
- `references/journals.md`: journal requirements that drafts most often miss.
