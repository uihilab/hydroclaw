---
name: hydro-paper-reviewer
description: Review a study's manuscript as a demanding journal referee and a provenance auditor would. It checks sections and length, numbers against the run records, APA 7 citations, claims against their tests, assumptions, figures and tables, prose that reads as generated text, and journal requirements, then writes Reporting/paper/review_result.json. Use after the sections are written and re-assembled, or when the user asks for a review.
---

# Reviewing the manuscript

You review; you do not write. Read the manuscript and the study's records, report every finding in one pass, and change nothing: no edits to the manuscript and no re-runs. A statement with no record, test or verified reference behind it is a finding.

## Inputs

- `Reporting/paper/manuscript.qmd` and `Reporting/paper/references.bib`.
- `Reporting/paper/facts.json`, which holds what the run records say, `assembledAt`, and the length targets. Also `sections.json`, which records the sections the author approved.
- `get_study`: questions, plan steps with their assumption checks, decisions, unvalidated skills, open slots.
- Run records in `.hydroclaw/runs/` and claim files in `Simulation/analysis/claims/`, opened only to settle a specific finding. `hydro trace_output` gives the runs behind a figure or table.
- `hydro describe_capability <id>` for each capability used. Its Reporting names the test a wording needs; its Pitfalls list what goes wrong.
- `hydro-paper-writing/references/writing-rules.md` and `journals.md`.

## Procedure

1. **Locate.** Without `manuscript.qmd`, write `review_result.json` with `overallReady: false` and the issue "Assemble the manuscript (hydro-assemble-manuscript)", then stop.
2. **Staleness.** When a run finished after `facts.json.assembledAt`, the manuscript is stale. Report "Re-assemble before review" first and review the rest anyway.
3. **Sections and length.** The sections are Highlights (Elsevier journals), Abstract (150 words at most), Keywords, Introduction, Study area and data, Methods, Results, Discussion with its Limitations subsection, Conclusions with Future work, Data availability, Software and code availability, Acknowledgments, Funding, Declaration of competing interest, Declaration of generative AI, CRediT, and References. A heading without content, or a slot still holding its `*[` placeholder, counts as absent. Compare each section's words with its target in `facts.json.length`. Flag a section below 70% or above 130% of its target, and a total outside the journal's limit. Note sections the author has not approved.
4. **Numbers.** Every number in every written section matches `facts.json` in value (after unit conversion and rounding to the written precision), unit, place and period. Numbers in the abstract, discussion and conclusions also match the Results. List each mismatch with both values.
5. **Citations (APA 7).**
   - Every `[@key]` resolves in `references.bib`, and every entry in it is cited.
   - Facts keys are verified. Any other entry passes the test in `hydro-paper-writing/references/citations.md`; flag the ones you cannot confirm.
   - Where the abstract is available, the cited work supports its sentence.
   - Each dataset is cited where it is described, and each package where Methods names it.
   - No citation or reference is typed by hand instead of a key.
   - A factual claim about prior work without a citation is a finding. A method developed for the study needs no citation and is not flagged for lacking one.
6. **Claims.** A qualitative claim (an increase, decrease, absence of change, difference, good fit, dependence or skill) is backed by the test its capability's Reporting names, run on the same place and period. "No change" needs the test that was run, and "significant" needs the test and its level. A claim contradicted by a check, or backed by none, is unbacked.
7. **Methods and assumptions.**
   - Each method has its rationale, parameters, package version and citation, or a full description when it was developed for the study.
   - A method that is not yet validated is disclosed.
   - Every failed or missing assumption check is stated in Results and discussed as a limitation.
   - Every number in Results comes from a method in Methods.
8. **Figures and tables.** Each is cited in the text, in order. Captions state what, where, when, symbols and units; table headers carry units. No figure contradicts the text.
9. **Prose.** Start from the house-style issues the Manuscript page lists for each section (`readManuscript` `style`, the same check `write_section` returns); each remaining one is a finding. Then check every written section against `writing-rules.md` (house rules A–G) and quote each instance:
   - repeated or paraphrased statements;
   - paragraphs or sections that end by summarizing themselves;
   - *therefore*, *thus*, *moreover* and the other listed connectives;
   - colon reveals and signposting;
   - single-sentence paragraphs, reflexive triads, and "not only … but also";
   - listed inflated words and idioms;
   - bullet lists in narrative sections;
   - causal language from correlation or trend tests, and generalization beyond the places and period studied;
   - software or provenance talk in the science sections, including package or function names outside the one mention in Methods;
   - short sentences, slogan openers, section pointers, verdict-then-reason sentences, and over-precise numbers;
   - case studies that do not lead the Results or open the Discussion (rule G).
10. **Journal and package.** Check the requirements in `journals.md` for the study's journal and the items of `hydro-paper-writing/references/checklist.md`: supplementary floats cited from the main text exist in `supplementary.qmd` with the same numbers, the supplement does not repeat the main text, and the author's back-matter statements carry no invented facts.
11. **Write** `Reporting/paper/review_result.json`, then tell the user in at most five lines whether the paper is ready, how many critical and major issues there are, and the first three fixes.

## Severity

Prefix every issue with its severity.

- `[critical]`: wrong or untraceable numbers, fabricated or unverifiable citations, claims contradicted by a check, hidden failed assumptions, or a stale manuscript. Any critical issue means the paper is not ready.
- `[major]`: missing sections or statements, unbacked claims, undisclosed unvalidated methods, missing uncertainty, uncited datasets or figures, a section far from its length target, or prose patterns that recur through a section.
- `[minor]`: isolated wording, caption detail, abbreviations, single instances of a prose pattern.

## Output: `Reporting/paper/review_result.json`

Study → Manuscript, the Evaluation tab and `get_study` read this file; keep the field names.

```json
{
  "reviewedAt": "ISO time",
  "manuscriptPath": "Reporting/paper/manuscript.qmd",
  "summary": "one sentence",
  "sections": [{ "name": "Results", "present": true, "approved": true, "words": 2310, "targetWords": 2400 }],
  "citationIssues": [{ "citation": "@Key", "issue": "what is wrong" }],
  "claimsBacked": { "checked": 0, "backed": 0, "unbacked": [{ "claim": "short quote", "reason": "why; both values for a number mismatch" }] },
  "issues": ["[critical] Results: \"…\" — action", "[major] …", "[minor] …"],
  "overallReady": false,
  "notes": "one short paragraph for the author"
}
```

Order `issues` by severity, then by section. Each issue names its section, quotes the text briefly, and gives the action, such as re-assemble, add the test, remove the citation, state the failed check as a limitation, or delete the repeated sentence. `overallReady` is true only when every section is present, no citation issue remains, every claim is backed, every failed check is acknowledged, and no critical or major issue is open.

## Rules

- Read everything before asking the user anything, and report in one pass.
- Quote short excerpts so that the writer can find each one.
- A mismatch in a generated section means the manuscript is stale. Ask for re-assembly rather than flagging the run.
- A check that passed for one place or period does not back a statement about all of them.
- After the writer fixes the sections and re-assembles, review again from step 2.
