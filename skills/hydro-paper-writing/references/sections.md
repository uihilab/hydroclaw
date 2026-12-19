# Section guide

This guide applies to any study HydroClaw runs: statistical analyses of records, physically based or data-driven
models, geospatial processing, field or laboratory data, forecasting, attribution, and combinations of these. It
follows the house blueprint of the Hydroinformatics Lab (FluxCell, WRR 2026; GRADIS, C&G 2026) adapted to
case-study papers, where the places and events the study examined are the evidence. Each section lists its
purpose, structure, contents and self-check. Word targets come from the facts sheet's Study part; the shares below
assume a 10,000-word main text. Examples only illustrate a form; their numbers and places are not facts.

Every paper follows one argument: a real problem at real places → what is not known or not possible yet → what
the study did → how far its results can be trusted (checks, uncertainty, evaluation) → what the places show →
what it means and where it stops.

---

## Front matter

**Title** (the `title` the assembler takes). A noun phrase of 10–20 words that states what was estimated or
found, for what process, where and when: "Joint Occurrence of Storm Surge and River Discharge at Three Gulf of
Mexico Estuaries, 1990–2023". No "Towards", "A Novel", "An Approach for", and no question titles.

**Keywords** (`keywords`, written with the abstract). Five to ten terms separated by semicolons, the most specific
first, none repeating a title word unless the field indexes it.

**Highlights** (`highlights`, Elsevier journals). Three to five lines of 85 characters at most, each a finding with
its number, never a feature or a method. This is the one place a list is allowed.

---

## Study area and data (`data`), about 11% (≈1,100 words)

**Purpose.** A reader can locate every place and knows exactly which data were used, from whom, at what resolution
and over which period. With that, the reader could request the same data again.

**Facts.** `get_facts {section: "data"}`: Study, Questions, Places, Datasets, Data citations, References available.

**Structure.**
1. *Study area.* Open with the places as the study uses them (catchments, reaches, aquifers, coastlines, cities, grid
   domains, station networks): identifiers as the agency issues them, location and size. With more than one place,
   **Table 1** is the study matrix (place, identifier, location, size, the questions that use it, the data and
   period), and a paragraph says why these places together answer the questions. Refer to the study-area figure
   when the facts list one. Physical setting (climate, land cover, geology, regulation) enters where it bears on the
   methods or results, with numbers only from the facts or a verified, cited source.
2. *Data.* Each data family gets a paragraph (product and provider with its citation key, variables and units,
   temporal and spatial resolution, stations or extent, period, version, access date), or a table plus short
   paragraphs when there are more than three. Station records need their network and quality flags; gridded and
   reanalysis products their grid and resolution; remote sensing its sensor, product level and processing; model
   output its model, version, configuration and scenario; field or laboratory data their sampling design.
3. *Preparation and screening.* Completeness and gaps, quality control, exclusions with their reasons, and
   transformations that change the data a reader would download (aggregation, unit conversion, regridding,
   reprojection, gap filling, detrending), from the facts and the recorded decisions only.

**Must.** Identifiers exactly as recorded, the full study period, every dataset cited by its key, and record counts
and periods that agree with the facts.

**Must not.** Data retrieved but never used, file names or folders, retrieval software, or setting described with
numbers the facts and verified sources do not contain.

**Self-check.** Could a reader re-request each dataset from this text? Is every place and dataset that the Results
use described here?

---

## Methods (`methods`), about 25% (≈2,500 words)

**Purpose.** A competent researcher in the field can reproduce the analysis and judge whether it suited the
question.

**Facts.** `get_facts {section: "methods"}`: Study, Questions, Datasets, Methods (with origin, implementation,
versions and references), Analysis decisions, Software, References available.

**Structure.**
1. *Overview paragraph.* What the analysis is made of, in the order it runs from data to results, the one principle
   that ties it together, and which methods serve which question. Refer to a workflow figure when the facts list one.
2. *One subsection per method or group of related methods,* in the order of the overview, with descriptive
   headings (`### Extreme-value analysis of skew surge`, `### Hydrodynamic simulation`). Each covers:
   - what the method estimates or simulates, and why it was chosen over the alternatives (the method graph's "use
     when", or a recorded decision);
   - the procedure in enough detail to repeat it: for statistical methods the distribution, estimator, test,
     window, thresholds and parameter values; for physically based models the domain, discretization, initial and
     boundary conditions, forcing, parameters, calibration and spin-up; for data-driven models the inputs, the data
     split and how leakage was prevented, the algorithm and hyperparameters; for geospatial processing the
     coordinate reference system, resolution, resampling and algorithms;
   - the assumptions and the diagnostic run for each, with its criterion;
   - how uncertainty was quantified (intervals, ensembles, bootstrap, sensitivity runs);
   - the implementation, naming the package once with its version and citation key, and never a function name.
3. *Evaluation design* (`### Evaluation design`, when the study evaluates or compares anything). The metrics, the
   benchmark, the evaluation period or data, the significance level, and the acceptance criteria as numbers, with
   a statement of whether thresholds were fixed before the results were computed.
4. *Analysis decisions,* folded into the subsections where they apply, each with its reason.
5. *Methods developed for the study.* A method whose origin is "developed for this study" is described as fully as
   an established one: purpose, inputs, steps or equations, parameter values, outputs, and the check it passed. A
   method not yet validated against published values is described as such.

**Equations.** Include an equation when it defines what was computed and the reader needs it to follow the
results (two to six in the main text). The introducing sentence ends so the equation completes it, symbols are
defined in a "where" clause right after it, and standard forms are copied from the cited source; never improvise
an equation for an established method. Long derivations go to the supplement.

**Must.** Every method behind a reported number, every parameter that changes a result, every package with its
version and citation, and every assumption check.

**Must not.** Results (output numbers), software plumbing (scripts, file reading, table joins, caching), function
names, or more than one sentence of textbook explanation of a standard tool.

**Self-check.** Does every number in the Results come from a method described here? Is every check described here
reported in the Results?

---

## Results (`results`), about 24% (≈2,400 words)

**Purpose.** Present what was found, with numbers, uncertainty and the outcome of each check, without interpretation.

**Facts.** `get_facts {section: "results", question}`, one question at a time when there are several.

**Structure.**
- The case studies lead (rule G). One subsection per question, in the order of the objectives, titled with the
  question's subject (`### Surge extremes and their joint occurrence with river flow`). A single-question study is
  organized by result type, places first.
- Each subsection opens with its main finding, its number and uncertainty, and the figure or table that shows it
  (finding first, pointer last). Then the supporting results; the comparisons across places, periods, scenarios
  or methods as numbers side by side; and the assumption checks with their statistics, including those that failed
  and what followed. Model studies report performance (calibration and evaluation, against the benchmark) before
  using the model's outputs.
- A table carries the key numbers of a subsection when more than about five would sit in one paragraph (one row
  per place, one column per quantity with its unit), and the text states the pattern.
- An anomaly gets its own paragraph: what happened, its cause, what was done, and the effect on every result.

**Figures and tables.** Embed each figure with the snippet the facts give and write its caption. Tables from the
facts may be trimmed, merged or reordered, but their numbers never change. Each gets a caption line.

**Must.** Units on every number, uncertainty with every estimate that has it, the place and period each number
refers to, and failed checks.

**Must not.** Re-described data or methods, packages or citations of software, mechanisms, comparison with the
literature, implications, numbers from memory or from other studies, or "significant" without its test.

**Self-check.** Does each number match the facts after conversion and rounding? Is each figure and table cited, in
order? Could the Discussion be written from this section alone?

---

## Introduction (`introduction`), about 14% (≈1,400 words)

Write it when the user asks (for a full draft, after Methods and Results).

**Purpose.** Show why the question matters at these places, what is known, what is not, and what the paper does.

**Structure.** Four to six paragraphs, each opening with a full, informative sentence.
1. The physical or societal problem and why it matters for this kind of place or system, with numbers where the
   literature gives them.
2. What is known, grouped by theme (processes, methods, regions, data), each with its primary studies and their
   findings, quantitative where possible. Reviews only alongside primary work.
3. Where those studies disagree or stop, ending on the gap stated precisely and bounded with citations ("we are not
   aware of a study that …").
4. What this study does, in sentences: the objectives in the order of the study's questions, and the approach
   (places, data, period, methods). No (i)…(v) enumeration.
5. The case studies as the demonstration: which places and events, and what each one lets the paper show.

**Must not.** Results, uncited general statements, section roadmaps, or a gap the Results do not address.

---

## Discussion (`discussion`), about 19.5% (≈1,950 words)

Write it when the user asks (for a full draft, after the Introduction).

**Purpose.** Say what the results mean, how they compare with prior work, how far they can be trusted, and what
follows from them. It is never a summary.

**Structure.** Three to five paragraphs or `###` subsections, each answering one "so what" question, opened by what
the case studies show for the field (rule G):
1. Interpretation of each main finding as an answer to its objective, recalling each result in one clause at most.
2. Comparison with prior studies, their numbers beside the study's, and the reasons for agreement or difference
   (period, method, data, place, scale).
3. Mechanisms: the physical, chemical, biological or human processes that explain the results, hedged to the
   evidence and cited.
4. Implications for practice and science.
5. `### Limitations` (300–600 words), by category: data and record length; methods and their assumptions, including
   failed or missing checks and unvalidated methods; processes not represented; validation limits; and how
   sensitive the main results are to the recorded decisions. Each limitation says what it does to the conclusions.
   Illustrative scenarios are stated plainly as such ("should not be interpreted as a reconstruction of …").

**Must not.** Numbers absent from the Results, causal claims beyond the evidence, or generic limitations.

---

## Conclusions (`conclusions`), about 4% (≈400 words)

Write it when the user asks. Three or four paragraphs: what the study established, with its headline numbers and
their uncertainty, one paragraph per main finding or group of findings; what the findings change for the problem
in the Introduction; then `### Future work`, one or two paragraphs naming the concrete next analyses in order of
priority. Findings are sentences, never a numbered list. Nothing appears here that is not in the Results or
Discussion.

---

## Abstract (`abstract`), 150 words at most

Write it last, when the user asks. One paragraph, no citations, every abbreviation expanded, in five moves:
the problem in one sentence; the gap and the objective; the places, data and period with the methods in one
sentence; the case-study results with their headline numbers and units (the most words); and the implication,
ending on the last concrete result. Check every number against the Results after any re-assembly that changed
results.

---

## Back matter

The assembler writes **Data availability** and **Software and code availability** from the records, and the
**Declaration of generative AI** from the agents and models recorded in the study's usage; never edit those. The
author's statements are slots: `acknowledgments` (data providers by name and program, computing resources),
`funding` (grant numbers, or the no-funding sentence), `competing` (the standard sentence unless the author says
otherwise), and `credit` (CRediT roles per author). Write them only from what the user states; mark anything not
stated `[AUTHORS TO CONFIRM]` and never guess author roles or grants.
