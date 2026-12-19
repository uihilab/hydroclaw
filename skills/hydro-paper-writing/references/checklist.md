# Checklist before the paper leaves HydroClaw

`write_section` checks the house rules on every save, and the Manuscript page lists what is left. Clear those
first, then read the paper once against this list.

## Argument

- The title states what was found or estimated, for what process, where and when; no "Towards", "Novel", "An approach".
- The abstract has 150 words or fewer and gives each place or event with its headline number.
- The case studies carry the argument: in the abstract, introduced in the Introduction, first in the Results, first
  in the Discussion.
- The Introduction states the gap precisely and the objectives in sentences, in the order of the questions.
- Every finding is backed by a figure or table, and every objective is answered in the Results.

## Facts

- Every number in the Abstract, Discussion and Conclusions also appears in the Results, with the same value and
  rounding; `numbersNotInRecords` is empty or each item is a justified conversion.
- No number, dataset, version, citation, author, grant or role was invented; open items carry `[AUTHORS TO CONFIRM]`.
- Statistics name their test, statistic, interval and sample size; thresholds say whether they were fixed before
  the results were computed.

## Floats

- Figures and tables are numbered in order of first citation and each is cited where its point is made.
- Captions are self-contained: place, period, data, panels, encodings, units and data source.
- Equations are numbered, introduced by the sentence they complete, and their symbols defined.
- Supplementary floats cited from the main text exist in `supplementary.qmd` with the same numbers.

## Language (house rules A–G; `styleIssues` is empty)

- No section pointers, bold run-in labels, colon reveals, verdict-then-reason sentences, lists or enumerations.
- No sentence under 15 words, no one-sentence paragraph, no slogan opener.
- No software, code, scripts, run records or file paths in the science sections.
- No repeated content across sections; Results do not re-describe methods; the Discussion does not retell results.
- One name per concept; SI-style units; en-dash ranges; sensible precision.

## Back matter and files

- Data and software availability, the generative-AI declaration and the references are as assembled; the
  acknowledgments, funding, competing interest and CRediT statements come from the authors.
- Highlights (Elsevier): three to five findings of 85 characters at most.
- Re-assemble after the last change, then open `manuscript.docx` and `supplementary.docx` and look at every page:
  figures readable, tables within the page, captions in place, references complete.
