# Writing rules

The manuscript must read as a paper written by the researchers who did the work, in the house style of the
Hydroinformatics Lab (Tulane University): long, connected sentences that carry numbers, one name per concept, no
adjective doing the work a number should do, and the case studies carrying the argument. Generated prose has
recognizable habits (it repeats itself, announces points before making them, stacks short declaratives, names the
software in every sentence, prints statistics to five digits). Each rule below removes one of them.

`write_section` checks the text against these rules and returns `styleIssues` (rule letter, excerpt, fix). Fix every
issue, save again, and report only when the list is empty or each remaining item is a deliberate exception you
name. The letters match the list below.

## Absolute rules (the checker flags each one)

**A. Abstract of 150 words at most,** one paragraph, no citations, no section pointers, every abbreviation expanded.
It ends on the last concrete result, never on a slogan.

**B. No pointers to sections.** Never write "(Section 3.2)", "described in the Methods section", "see below", "as
discussed above" or "in this section, we". The paper is ordered so the reader needs no directions. Cite only
figures, tables and equations (`@fig-x`, `@tbl-x`, `@eq-x`). For the supplement, cite its floats ("Supplementary
Table S3"), or write "the Supplementary Material gives …" without a section number.

**C. No colon-led emphasis.** No bold run-in labels that open a paragraph ("**Data screening.** The records…"), no
sentence that sets up a payoff with a colon ("This matters for one reason: …", "The result: …"), and no colon
before an equation or a definition. Make the term the subject of the sentence: "The second screening step, the
coverage test, removed calendar years with less than 90% of hourly records." When a block needs a label, it needs
a `###` subheading. Colons remain for ratios, times and table captions.

**D. No verdict then justification.** Never state a verdict and then justify it ("This is expected because…",
"This matters because…", "The reason is…", "which is what X needs"). Put the cause inside the sentence that
reports the finding: "Discharge peaks lagged surge peaks by 3 days at Galveston and Pensacola and by 9 days at
Apalachicola, where the larger basin routes the flood wave more slowly [@key]."

**E. No short sentences, anywhere.** Every sentence of running text has at least 15 words, not counting
parentheses, citations and inline math. Join a short fact to its neighbour with "and", "whereas", "so" or a
relative clause; never split a long sentence into short ones. A paragraph never opens with a slogan-like sentence
that the rest explains; the first sentence carries content (the subject with its specifics, a finding with its
number, or the context the paragraph builds on). No one-sentence paragraphs: a paragraph develops one point in
three to seven sentences.

**F. No lists in the narrative,** neither bullets nor inline "(i) … (ii) …" enumerations. Many parallel items
belong in a table; objectives and findings are written as sentences.

**G. The case studies carry the argument.** The places, events and questions the study examined appear in the
abstract with their headline numbers, are introduced in the Introduction, lead the Results, and open the
Discussion. Supporting analyses (sensitivity runs, method comparisons) follow them.

## Say each thing once (R)

- Each fact, number or claim appears once in the paper, in the section it belongs to. Results never re-describe
  the data or the method that produced a number ("computed from NOAA hourly records with hatyan [@…]"); they name
  the quantity and give its value. The Discussion interprets results without restating them, recalling a finding
  in one clause at most. The Conclusions state findings without retelling the methods.
- A paragraph does not end by summarizing itself, and a section does not end by summarizing the section.
- Do not paraphrase the previous sentence, and do not repeat the question, the place or the period in every
  paragraph; name them where they are first needed.
- A defined term keeps one name throughout (streamflow or discharge, not both; gauge or gage, not both; model or
  simulator, not both).

## Software belongs in one place (S)

Science sections describe methods, never software. Methods names each package once, where its method is
described, as "the extRemes package (version 2.1; Gilleland & Katz, 2016)", and never again. No code spans, no
`package::function` or `module.function()` calls, no "using pandas", no scripts, pipelines, run records, step ids,
file paths, or HydroClaw: the Data and Software availability statements carry provenance. A routine operation
(joining tables, reading files, grouping by month) is described by what it does to the data, without a tool.

## Make direct statements

- Subject and verb early, and name the actor: "Peak discharge increased at all three gauges", not "It can be
  observed that there was an increase in peak discharge".
- Make the point instead of announcing it: no "It is important to note that…", "The following paragraphs
  present…", rhetorical questions, or "Figure 3 shows that…" at the start of a paragraph (P). Finding first,
  pointer last: "Annual maxima at Pensacola exceeded 1.5 m in 11 of 33 years (@fig-q4-levels)."
- State the claim at the strength the evidence supports, once. One hedge where needed (*suggests*, *indicates*,
  *is consistent with*); never stacked hedges ("may potentially suggest").
- Adjectives must be checkable: "large" becomes "4,800 km²", "accurate" becomes "within 3% of the gauged peak".
- Present tense for established knowledge and for what a figure or table shows; past tense for what was done and
  found. "We" for choices; one choice of voice throughout the paper.
- An anomaly is explained in this order: what happened, its cause, what was done, and the effect of that on every
  result it touches.

## Words to leave out (W)

- Connectives that only signal logic: *therefore, thus, hence, moreover, furthermore, additionally, consequently,
  notably, importantly, interestingly, indeed, overall, ultimately, in conclusion, in summary*. The order of the
  sentences carries the logic; when a causal or contrastive link is the content, state the relation itself
  ("because the record ends in 2009", "unlike the coastal stations").
- Inflated words: *crucial, pivotal, vital, key* (as an adjective), *robust* (outside its statistical sense),
  *novel, comprehensive, holistic, seamless, cutting-edge, state-of-the-art, unprecedented, paramount, myriad,
  plethora, immense*.
- Generated-text idioms: *delve, underscore, highlight* (as a verb for findings), *shed light on, pave the way,
  play a role, in the realm of, the landscape of, a testament to, navigate, harness, leverage, utilize, unlock,
  foster, tapestry, intricate, multifaceted, it is worth noting, it should be noted, in order to*.
- Vague intensifiers: *very, highly, extremely, clearly, obviously, significantly* (unless it names a test),
  *substantially* without a number.
- Reflexive triads, "not only … but also", and "X, not Y" used for rhythm. Em dashes at most once per paragraph.

## Numbers and units (N)

- Every number comes from the facts, in the study's units, converted with exact factors; unit systems never mix.
- Precision follows the data: two or three significant digits for statistics and fitted parameters (τ = 0.085,
  ξ = −0.078, r = 0.21), and the measurement's resolution for observations. Round so the last digit is meaningful
  and never across a decision threshold. The number check allows rounding to the written precision.
- Units on every value, written as the field reads them: m³ s⁻¹ (in the qmd `m^3^ s^−1^`), km², mm d⁻¹, °C; never
  m3/s, cfs or km2 in the text. Thousands separators (55,024); scientific notation as 2.4 × 10⁻⁷.
- Ranges with an en dash (1990–2023, 0.1–0.3 m) or "0.1 to 0.3 m"; never a hyphen.
- An estimate comes with its uncertainty when the method gives one, as an interval with its level and type
  ("95% profile-likelihood interval"). Every ratio names both sides ("11 times larger than the 10-year level,
  3.0 m against 0.27 m").
- Spell out numbers below ten in text unless they carry a unit. Dates in text as "13 September 2008", ISO in tables.
- Quote identifiers (stations, products, model versions) exactly as the facts give them.
- On first use, give a quantity in the form the field reads most easily, with its equivalent where the field
  expects one: a return period with its annual exceedance probability, a skill score with its benchmark, a grid
  resolution with its coordinate reference system.
- When more than about five numbers would sit in one paragraph, use a table and state the pattern in the text.

## Statistics and evidence

- A statistical claim names the test, the statistic, the p-value or interval, and the sample size, with the
  significance level stated once in Methods. "Significant" appears only with its test; "no change" means "no change
  detected at the stated level".
- Effect sizes with units, not p-values alone. Model performance with the metric, the period and the data it was
  evaluated on, separately for calibration and evaluation, and against a benchmark when one was run.
- Correlation, trend and attribution tests do not establish cause. A failed assumption check is reported with its
  statistic and with what was done about it.

## Before and after (from HydroClaw drafts)

The numbers and places in these rewrites illustrate the form only; they are not facts of any study, and a
section takes its numbers from its own facts.

**Software in the text.**
- Before: "Annual block maxima of tidal-cycle skew surge were extracted over the 1990–2023 study period using
  `pandas`, … fitted … by maximum likelihood estimation using the `ismev` package (`ismev::gev.prof`)."
- After: "Annual maxima of tidal-cycle skew surge were taken from the calendar years 1990–2023 with at least 90% of
  hourly records, and a generalized extreme value (GEV) distribution was fitted to them by maximum likelihood
  (Coles, 2001), with return-level intervals from the profile likelihood." The package and its version are named
  once, where the GEV fit is first described.

**Results that repeat the methods.**
- Before: "Across the 1990–2023 study period, tidal-cycle skew surge calculated from NOAA CO-OPS hourly water-level
  and astronomical tide records with `hatyan` encompassed 18,307 tidal cycles at Galveston Pier 21…"
- After: "The skew-surge records held 18,307 tidal cycles at Galveston Pier 21, 12,505 at Pensacola and 22,729 at
  Apalachicola, and their 99th percentiles were similar at the three stations (0.52, 0.45 and 0.48 m)."

**Over-precise statistics and a short sentence.**
- Before: "Same-day (lag-0) correlation was $r = 0.1271$ at Galveston Pier 21, $r = 0.09461$ at Pensacola, and
  $r = 0.2052$ at Apalachicola."
- After: "Same-day correlation between skew surge and discharge was weak at all three estuaries (r = 0.13, 0.095
  and 0.21 at Galveston, Pensacola and Apalachicola) and rose to its maximum when discharge lagged surge by 3 days
  at the two western stations and by 9 days at Apalachicola (@fig-q4-dependence)."

**Colon reveal.**
- Before: "The ordering ran from west to east: Galveston Bay exhibited a circular mean compound date of DOY 48.3…"
- After: "Mean compound dates moved later from west to east, from day 48 at Galveston Bay to day 71 at Apalachicola
  Bay, as the concentration of events around that date rose from 0.31 to 0.52."

**Verdict then justification.**
- Before: "At Galveston, the record was shorter. This is because years with less than 90% coverage were excluded."
- After: "The Galveston fit used 13 annual maxima, fewer than the 31–33 at the other stations, because 21 calendar
  years held less than 90% of hourly records."

## Figures

- Embed figures with the facts' snippet `![Caption](path){#fig-id}` and refer to them as `@fig-id`; the renderer
  numbers them. Cite every figure in the text, in order of first mention, before or where it appears.
- The caption lets a reader understand the figure without the text. Its first sentence states what the whole
  figure shows, with its conditions (place, period, data). Then each panel in order, "(a) … (b, c) …"; the
  encodings once ("solid lines: fitted GEV; points: annual maxima; shading: 95% interval"); units; and the data
  sources at the end. No interpretation in captions. Usually 40–120 words.
- Never edit a figure by hand; a change regenerates it under the same file name.

## Tables

See `tables-equations-captions.md`. Caption line `: Caption.` after the table, units in column headers in
parentheses, uniform precision within a column, numbers right-aligned. The text states the point and cites the
table without repeating its contents.

## Checklist before saving

1. Does any sentence repeat, paraphrase or summarize another, here or in another section? Delete it.
2. Is any sentence under 15 words, any paragraph a single sentence, or any opener a slogan? Join or develop it.
3. Any colon reveal, bold label, section pointer, verdict-then-reason, list, or word from the lists above? Rewrite.
4. Does any sentence name software, code, scripts or files in a science section? Describe the method instead.
5. Does every number trace to a fact, with its unit, its uncertainty and a sensible precision?
6. Does every claim have a citation, a test or a fact behind it?
7. Save, read `styleIssues` and `numbersNotInRecords`, and fix both before reporting.
