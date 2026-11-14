# Section guide

This guide applies to any study: statistical analyses of records, physically based or data-driven models, geospatial processing, field or laboratory data, forecasting, attribution, and combinations of these. Each section lists its purpose, structure, contents and self-check. Word targets come from the facts sheet's Study part; the shares below assume a 10,000-word main text. Examples in this guide only illustrate a form. Their numbers and places are not facts.

---

## Study area and data (`data`), about 11% (≈1,100 words)

**Purpose.** A reader can locate every place and knows exactly which data were used, from whom, at what resolution and over which period. With that, the reader could request the same data again.

**Facts.** `get_facts {section: "data"}`: Study, Questions, Places, Datasets, Data citations, References available.

**Structure.**
1. *Study area.* Describe each place as the study uses it, whether a catchment, reach, aquifer, coastline, city, grid domain, region or network of stations. Give its identifiers as the agency issues them, its location, and its size (drainage area, domain extent, number of stations). With several places, add a table (place, identifier, location, size, the questions that use it) and a paragraph on why these places together answer the questions. Refer to the study-area figure when the facts list one. Physical setting (climate, land cover, geology, regulation) is included where it bears on the methods or results. Numbers for it must come from the facts or from a verified, cited source.
2. *Data.* Give each dataset its own paragraph, or use a table plus short paragraphs when there are more than three. For each, state the product and its provider with the citation key, the variables and units, the temporal and spatial resolution, the stations or extent, the period, the version, and the access date. Data types differ in what they need. Station records need their network and quality flags. Gridded and reanalysis products need their grid, resolution and assimilation. Remote sensing needs its sensor, product level and processing. Model output needs its model, version, configuration and scenario. Field or laboratory data need their sampling design and protocol.
3. *Preparation and screening.* Cover completeness and gaps, quality control, the exclusions with their reasons, and transformations that change the data a reader would download: aggregation, unit conversion, regridding, reprojection, gap filling and detrending. Include only what the facts or the recorded decisions show.

**Must.** Identifiers exactly as recorded, full study period, every dataset cited by its key, and record counts and periods that agree with the facts.

**Must not.** Data retrieved but never used, file names or folders, or setting described with numbers the facts and verified sources do not contain.

**Self-check.** Could a reader re-request each dataset from this text? Is every place and dataset that the Results use described here?

---

## Methods (`methods`), about 25% (≈2,500 words)

**Purpose.** A competent researcher in the field can reproduce the analysis and judge whether it suited the question.

**Facts.** `get_facts {section: "methods"}`: Study, Questions, Datasets, Methods (with origin, implementation, versions and references), Analysis decisions, Software, References available.

**Structure.**
1. *Overview.* Describe the analysis from data to results in the order it runs, and how that sequence answers each question. With several questions, state once which methods serve which question.
2. *One subsection per method or group of related methods,* in the order of the overview, with descriptive headings (`### Extreme-value analysis`, `### Hydrodynamic simulation`, `### Model evaluation`). Each subsection covers:
   - what the method estimates or simulates, and why it was chosen over the alternatives, using the method graph's "use when" or a recorded decision;
   - the procedure in enough detail to repeat it, by kind of method:
     - statistical methods: the distribution, estimator, test, window, thresholds and parameter values;
     - physically based models: the domain, discretization, initial and boundary conditions, forcing, parameters, calibration, and the spin-up period;
     - data-driven models: the inputs, the data split and how leakage was prevented, the architecture or algorithm, the hyperparameters and how they were chosen;
     - geospatial processing: the coordinate reference system, resolution, resampling and algorithms;
   - the assumptions and the diagnostic run for each, with the criterion used;
   - how uncertainty was quantified (intervals, ensembles, bootstrap, sensitivity runs);
   - how results were evaluated: metrics, benchmarks, and the evaluation period or data;
   - the implementation: package, version and function, with each package cited by its key.
3. *Analysis decisions,* folded into the subsections where they apply: each recorded choice with its reason.
4. *Methods developed for the study.* A method whose origin in the facts is "developed for this study" is described as completely as an established one. Cover its purpose, inputs, steps or equations, parameter values, outputs and the check it passed. It needs no citation. A method not yet validated against published values is described as such.

**Equations.** Include an equation when it defines what was computed and the reader needs it. Copy standard forms from the cited source, number them, and define every symbol. For a method developed in the study, write its equations from its procedure in the facts. Never improvise an equation for an established method.

**Must.** Every method behind a reported number, every parameter that changes a result, every package with its version and citation, and every assumption check.

**Must not.** Results (output numbers), software plumbing (scripts, pipelines, caching, step ids), or more than one sentence of textbook explanation of a standard tool.

**Self-check.** Does every number in Results come from a method described here? Is every check described here reported in Results?

---

## Results (`results`), about 24% (≈2,400 words)

**Purpose.** Present what was found, with numbers, uncertainty and the outcome of each check, without interpretation.

**Facts.** `get_facts {section: "results", question}`, one question at a time when there are several.

**Structure.**
- One subsection per question, in the order of the objectives, titled with the question's subject (`### Surge extremes and their joint occurrence with river flow`). A single-question study is organized by result type instead.
- Within a subsection, open with the main finding and its number and uncertainty. Follow with the supporting results, comparisons across places, periods, scenarios or methods as numbers side by side, and the assumption checks with their statistics, including those that failed and what followed. Use a table when more than about five numbers would sit in one paragraph.
- Model studies report performance before using the model's outputs: the metrics for calibration and evaluation, and against the benchmark.
- Cite every figure and table where its point is made, in numerical order.

**Figures and tables.** Embed each figure with the snippet the facts give and write its caption. Tables from the facts may be trimmed, merged or reordered, but their numbers never change. Each gets a caption line.

**Must.** Units on every number, uncertainty with every estimate that has it, the place and period each number refers to, and failed checks.

**Must not.** Mechanisms, comparison with the literature, implications, restated methods, numbers from memory or from other studies, or "significant" without its test.

**Self-check.** Does each number match the facts after conversion and rounding? Is each figure and table cited, in order? Could the Discussion be written from this section alone?

---

## Introduction (`introduction`), the author's, about 14% (≈1,400 words)

Write it only when the user asks.

**Purpose.** Show why the question matters, what is known, what is not, and what the paper does.

**Structure.** Write five to seven paragraphs.
1. The problem and its importance for science or practice, for this kind of place or system.
2. What is known, grouped by sub-topic (processes, methods, regions, data), each group with its primary studies and their findings, quantitative where possible. Cite reviews only alongside primary work.
3. Where those studies disagree or stop.
4. The gap this study fills, stated precisely.
5. The objectives, numbered and matching the study's questions in order, and a sentence on the approach (place, data, period, method).

**Must not.** Results, uncited general statements, or a gap that the Results do not address.

---

## Discussion (`discussion`), the author's, about 19.5% (≈1,950 words)

Write it only when the user asks.

**Purpose.** Say what the results mean, how they compare with prior work, how far they can be trusted, and what follows from them.

**Structure.**
1. Interpretation of each main finding as an answer to its objective. Recall each result in at most one sentence; never retell it.
2. Comparison with prior studies, with their numbers beside the study's, and the reasons for agreement or difference (period, method, data, place, scale).
3. Mechanisms: the physical, chemical, biological or human processes that explain the results, hedged to the evidence and cited.
4. Limitations: failed or missing checks, record length, data quality, model structure, unvalidated methods, and how sensitive the main results are to the recorded decisions. For each limitation, say what it does to the conclusions.
5. Implications for practice and science, and the work that would remove the main uncertainty.

**Must not.** Numbers absent from the Results, or causal claims beyond the evidence.

---

## Conclusions (`conclusions`), the author's, about 4% (≈400 words)

Write it only when the user asks. Open with one paragraph on the aim and approach. Then give numbered findings, one per objective, each with its key number and uncertainty. Close with a paragraph on what the findings change and what remains open. Nothing appears here that is not in the Results or Discussion.

---

## Abstract (`abstract`), the author's, 150–300 words

Write it only when the user asks, and last. One paragraph with no citations and no undefined abbreviations. It moves from context to gap and objective, then place, data and period, then methods, then two or three key results with numbers and units, then the implication. Check every number against the Results after any re-assembly that changed results.
