---
name: hydro-paper-writing
description: Write a study's manuscript from its facts sheet and run records as a full research article (about 10,000 words by default) in the house style of the Hydroinformatics Lab, with APA 7 citations, a supplement derived from the records, and a Word file with the house styles. The agent drafts Study area and data, Methods and Results; the abstract, introduction, discussion, conclusions, highlights and keywords when the user asks, or all of them when the user asks for a full draft. Use at the Manuscript stage, or to draft, revise or answer notes on a section.
---

# Writing the manuscript

The paper is written from evidence. The assembler gathers what the run records say into a facts sheet
(`Reporting/paper/facts.md`), lays out `manuscript.qmd` with a slot for each section, derives the supplement
(`supplementary.qmd`: every dataset request, analysis setting, decision, full result table, software version and
unused figure), writes the availability statements and the generative-AI declaration, and renders both to Word in
the house style. You turn the facts into a journal article, and the author approves each section on Study →
Manuscript. Writing never computes anything: when a fact is wrong or missing, fix the analysis (re-run the step,
`record_decision`), then re-assemble.

A paper the author can submit with light edits is the goal. Draft every section to its target length from
substance, in the house style, so the author edits content rather than rewriting prose.

## Who writes what

| Section | Slot | Written by | Facts |
|---|---|---|---|
| Study area and data | `data` | you, when asked; the author approves | `get_facts {section: "data"}` |
| Methods | `methods` | you, when asked; the author approves | `get_facts {section: "methods"}` |
| Results | `results` | you, when asked; the author approves | `get_facts {section: "results", question}` |
| Introduction, Discussion, Conclusions, Abstract, Keywords, Highlights | `introduction`, `discussion`, `conclusions`, `abstract`, `keywords`, `highlights` | the author; you when the user asks or asks for a full draft | `get_facts {section: "all"}`, the written sections, verified literature |
| Acknowledgments, Funding, Competing interest, CRediT | `acknowledgments`, `funding`, `competing`, `credit` | the author; you only from what the user states | the user's own words; `[AUTHORS TO CONFIRM]` for anything not stated |
| Data and software availability, Generative AI declaration, References, supplement | none | the assembler | never edit these |

## Procedure

1. **Orient.** Call `get_study`. Every question you report needs a finished run. If `manuscript` is null, assemble
   with `hydro run_hydro_skill {skill_id: "hydro-assemble-manuscript", params: {title, authors, journal,
   target_words}}`. The title follows the pattern in `references/sections.md` (what was found, for what process,
   where and when); `journal` is `generic`, `agu` or `copernicus`; `target_words` defaults to 10000. Assembly
   rewrites the facts sheet and the supplement and keeps the text of every slot.
2. **Fix the argument before writing.** From `get_facts {section: "all"}`, write a private note: a one-sentence
   claim of the paper, the three to five findings that support it (each tied to a figure or table), which places or
   events carry the argument (they lead the Results and open the Discussion), and which result goes to the
   supplement. Cut nothing from the facts; decide only where each piece belongs.
3. **Read only what the section needs.** `get_facts` returns that section's facts (units, period, length target,
   places, datasets, methods, decisions, software or results, the supplement's tables, and the citation keys with
   their APA 7 forms). Leave run records and scripts unopened unless a fact you need is missing, and say so rather
   than guess.
4. **Plan the section.** Read its guide in `references/sections.md` and write a private paragraph plan: one line
   per paragraph with its point, its facts, its keys and its float. Plan enough paragraphs to reach the target from
   substance (see Length).
5. **Write** under `references/writing-rules.md` (house rules A–G, numbers, statistics) and, for floats,
   `references/tables-equations-captions.md`. Cite as `references/citations.md` describes.
6. **Save** with `hydro write_section {section, text}`. The reply gives `styleIssues` (house-style violations, each
   with its fix), `numbersNotInRecords`, and the words against the target. Rewrite every flagged sentence and save
   again until `styleIssues` is empty, or each remaining item is a deliberate exception you name in your report.
   Each listed number is a conversion or rounding you can justify, or an error to fix.
7. **Stop and report** in three lines at most: what the section covers, its length against the target, and what you
   are unsure of (a missing fact, an emphasis to confirm, a reference you could not verify). Wait for the author's
   approval before the next section, unless the user asked for a full draft.
8. **When every section is approved,** re-assemble (the Word files and the supplement are rebuilt) and follow
   `hydro-paper-reviewer`.

## A full draft in one pass

When the user asks for the whole paper, write the sections in this order, saving each and clearing its
`styleIssues` before the next: Methods, Results (one question at a time), Study area and data, Introduction,
Discussion (with its Limitations subsection), Conclusions (with Future work), Abstract, Keywords, Highlights. The
back-matter slots are filled only from what the user has told you. Then report once: the length of each section
against its target, the open `[AUTHORS TO CONFIRM]` items, and the references you could not verify. The author
approves sections afterwards.

## Length

A research article here runs to about 10,000 words of main text, abstract to conclusions, without references,
tables or captions; the abstract is 150 words at most. The facts sheet's Study part lists the target for each
section, scaled from `target_words`. A journal limit (`references/journals.md`) overrides the target. The target
is reached with substance: the reasoning behind each choice, each assumption and how it was checked, the evidence
for each finding, comparisons across places, periods, methods and questions, and the mechanisms and limits in the
Discussion. Padding, repetition and restated methods never fill it. When the facts cannot support the target,
stop short and give the reason in your report.

## Methods developed in the study

A method with no reference in the facts (origin "developed for this study") belongs in Methods like any other
method. Describe it in full: what it computes and why the study needed it, its inputs, its steps or equations, its
parameters with their values, its outputs, and how it was checked. It needs no citation. Cite the established
components it builds on when the facts give their keys. A method implemented for the study but not yet validated
against published values is described as such.

## Author's notes

The author's notes are in `Reporting/paper/notes.json`. A note's `target` is a section id or `fig:<id>`. When asked
to address them, change only the targeted section, or regenerate only the targeted figure under the same file
name. Then set each note's `status` to `addressed` with a one-line `reply` saying what changed. If a note
conflicts with the facts, leave its status `open` and give the reason in `reply`. Keep the author's own wording
unless a note asks you to change it, and never delete content the author wrote without asking.

## Hard rules

- Every number comes from the facts. A trend, difference, fit or significance needs the test or check that backs it
  (`hydro describe_capability` names it in the capability's Reporting).
- Cite only verified works, through their keys. The paper is formatted in APA 7 from the keys; never type a
  citation or a reference by hand.
- Science sections never mention HydroClaw, the agent, scripts, run records, step ids, file paths, code or function
  names; Methods names each package once with its version and key. The availability statements carry provenance.
- Never invent a fact, author, affiliation, grant, role or acknowledgment: write `[AUTHORS TO CONFIRM]`.
- Report failed or missing assumption checks, unvalidated methods and data gaps.
- Edit only the section you were asked for. Generated sections, the YAML header and the slot markers stay untouched.

## Files

- `references/sections.md`: the blueprint (front matter, every section's purpose, structure, contents and
  self-check, back matter), for any kind of study.
- `references/writing-rules.md`: house rules A–G and how the prose must read, with before-and-after rewrites of
  HydroClaw drafts; `write_section` checks them.
- `references/tables-equations-captions.md`: tables, equations and captions in Quarto syntax.
- `references/supplementary.md`: what the supplement holds and how the main text cites it.
- `references/citations.md`: APA 7 citations through keys, what counts as verified, and adding a reference.
- `references/journals.md`: journal requirements that drafts most often miss.
- `references/checklist.md`: the pass before the paper goes to co-authors or a journal.
