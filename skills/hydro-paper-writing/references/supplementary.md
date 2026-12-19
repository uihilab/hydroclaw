# Supplementary material

The main text carries the argument; the supplement carries what a reviewer needs to reproduce or audit it that the
main text does not already say. It never repeats the main text: no second description of the data, places,
methods or results.

## What the assembler writes

`Reporting/paper/supplementary.qmd` (and `supplementary.docx`) is derived from the run records on every assembly,
with its sections numbered S1, S2, … in this order, each present only when the study has it:

| Section | Holds |
|---|---|
| Data records | every dataset with its request, period, retrieval date, record count and citation |
| Analysis settings | the settings of every analysis step, in the order the analysis ran |
| Analysis decisions | every recorded choice with its reason and the question it applies to |
| Result records | the complete result tables of every step |
| Reproduction of published values | each check of a method against published values, with its tolerance |
| Software | runtimes and packages with the versions recorded at run time |
| Additional figures | figures the main text does not embed, with a caption for the author to confirm |

Its tables and figures are numbered S1, S2, …; the facts sheet's "Supplementary material" part lists them with
their numbers.

## How the main text uses it

- Cite supplement floats by number where the main text summarizes them: "(Supplementary Table S2)",
  "(Supplementary Figure S1)". For material without a float, write "the Supplementary Material gives …", never a
  section number (house rule B).
- When a detail lives in the supplement (every setting, the full per-place table, each sensitivity run), the main
  text keeps the summary or the range and cites the float, so the detail appears once.
- Methods keep the settings that change a result; the full list of step settings stays in the supplement.
- Results keep the key numbers and a summary table; the complete tables stay in the supplement.
- Figures of secondary results stay in the supplement unless the argument needs them.

## What the author adds

The supplement opens with an author's note to delete before submission. The author checks the captions of the
additional figures (marked `[AUTHORS TO CONFIRM caption]`), removes records the paper does not need, and adds any
derivation the Methods cite as "given in the Supplementary Material". Text the author adds follows the same
writing rules as the main text.
