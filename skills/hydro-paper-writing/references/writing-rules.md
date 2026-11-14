# Writing rules

The manuscript must read as written by the researchers who did the work. Generated prose has recognizable habits: it repeats itself, announces points before making them, links every sentence with a connective, packs ideas into threes, and closes paragraphs with a summary. Each rule below removes one of those habits. Apply all of them to every section, including revisions.

## Say each thing once

- Each fact, number or claim appears once in the paper, in the section it belongs to. The Discussion interprets results without restating them; one sentence recalling a finding before interpreting it is the limit. The Conclusions state findings without retelling the methods.
- A paragraph does not end by summarizing itself, and a section does not end by summarizing the section.
- Do not paraphrase the previous sentence, and do not restate a point in different words for emphasis.
- Do not repeat the question, the place or the period in every paragraph; name them where they are first needed.
- Vary the vocabulary only when the meaning changes. A defined term keeps one name throughout (streamflow or discharge, not both; model or simulator, not both).

## Make direct statements

- Put the subject and the claim first: "Peak discharge increased at all three gauges" rather than "It can be observed that there was an increase in peak discharge".
- Make the point instead of announcing it. No signposting such as "In this section, we describe…", "It is important to note that…", "It is worth mentioning…" or "The following paragraphs present…".
- No colon reveals. A sentence never sets up a payoff with a colon ("This matters for one reason: …", "The answer is simple: …", "Here is why: …", "The result: …"). Colons are for lists and ratios, and introduce a list only after a complete sentence that needs it.
- No rhetorical questions.
- State the claim at the strength the evidence supports, once. Hedge with one word where needed (*suggests*, *indicates*, *is consistent with*); never stack hedges ("may potentially suggest").

## Words and connectives to leave out

- Connectives that only signal logic: *therefore, thus, hence, moreover, furthermore, additionally, consequently, notably, importantly, interestingly, indeed, overall, ultimately, in conclusion, in summary, to summarize*. The order of the sentences carries the logic. When a causal or contrastive link is the content, state the relation itself ("because the record ends in 2009", "unlike the coastal stations").
- Inflated words: *crucial, pivotal, vital, key* (as an adjective), *robust* (outside its statistical sense), *novel, comprehensive, holistic, seamless, cutting-edge, state-of-the-art, groundbreaking, paramount, myriad, plethora*.
- Generated-text idioms: *delve, underscore, highlight* (as a verb for findings), *shed light on, pave the way, play a role, plays a crucial role, in the realm of, the landscape of, a testament to, navigate, harness, leverage, unlock, foster, tapestry, intricate, nuanced, multifaceted, it is worth noting, it should be noted*.
- Vague intensifiers: *very, highly, extremely, clearly, obviously, significantly* (unless it names a statistical test), *substantially* without a number.

## Sentences and paragraphs

- No single-sentence paragraphs. A paragraph develops one point in three to seven sentences: the point, the evidence, and what it implies or limits.
- Vary sentence length and structure. A run of short declaratives reads as a list; a run of long compound sentences hides the point. Mix them.
- No reflexive triads. List three items only when there are three; two or four are as common in real findings.
- No "not only … but also", and no "X, not Y" contrast used for rhythm.
- Em dashes at most once per paragraph. Prefer commas, parentheses or a new sentence.
- No bullet lists in the narrative sections. Lists belong in tables, or in numbered objectives and findings where the section guide asks for them.
- Each sentence adds information. Delete any sentence that only connects, previews, emphasizes or repeats.

## Voice and tense

- Past tense for what was done and found; present tense for established knowledge, for what a figure or table shows, and for general conclusions.
- Active voice where it is clearer. "We" is acceptable in most journals; keep one choice throughout the paper.
- Formal register without stiffness: "We used daily records because hourly data were missing before 1987", not "Daily records were utilized owing to the unavailability of hourly data".

## Numbers and units

- Every number comes from the facts, in the study's units. Convert with exact factors and never mix unit systems.
- Units follow SI style (m³ s⁻¹ or m³/s, chosen once; km²; mm d⁻¹; °C) and appear on every value.
- Precision follows uncertainty. Round so the last digit is meaningful, and never round across a decision threshold.
- An estimate comes with its uncertainty when the method provides one, as an interval with its level and type ("90% confidence interval", "5th–95th percentile of the ensemble").
- Spell out numbers below ten in text unless they carry a unit. Write dates in text as "13 September 2008" and in tables as ISO dates.
- Quote identifiers (stations, products, model versions) exactly as the facts give them.
- On first use, give a quantity in the form the field reads most easily, with its equivalent where the field expects one. Examples: a return period with its annual exceedance probability, a model skill score with the benchmark it improves on, a grid resolution with its coordinate reference system.

## Statistics and evidence

- A statistical claim names the test, the statistic, the p-value or interval, and the sample size, with the significance level stated in Methods.
- "Significant" appears only with its test. "No change" means "no change detected at the stated level" and needs the test that was run.
- Give effect sizes with units, not p-values alone.
- Model performance is reported with the metric, the period and the data it was evaluated on, separately for calibration and evaluation where both exist, and against a benchmark when one was run.
- Correlation, trend and attribution tests do not establish cause. State what the evidence supports.
- A failed assumption check is reported with its statistic and with what was done about it.

## Figures

- Embed figures with the facts' snippet `![Caption](path){#fig-id}` and refer to them with `@fig-id`. The renderer numbers them.
- The caption carries what the image does not, since images have no titles. It says what is shown, where, when, what each line, symbol, color and panel means, the units, and the data source. Its first sentence states the figure's content or message.
- Panels are lettered (a), (b) and each is described in the caption.
- Cite every figure in the text, in order of first mention, before it appears.
- Never edit a figure by hand. A change is made by regenerating the figure under the same file name.

## Tables

- A caption line follows the table: `: Caption.`
- Column headers carry units in parentheses. Precision is uniform within a column.
- The text states the point and cites the table without repeating its contents.
- A table of more than about 15 rows goes to the supplement; mention it in your report.

## Checklist before saving

Read the section once for each item.

1. Does any sentence repeat, paraphrase or summarize another? Delete it.
2. Is there any *therefore*, *thus*, *moreover*, colon reveal, signpost phrase or word from the lists above? Rewrite the sentence.
3. Is any paragraph a single sentence? Develop it or merge it.
4. Does every number trace to a fact, with its unit and uncertainty?
5. Does every claim have a citation, a test or a fact behind it?
6. Does any sentence describe software instead of science? Remove it.
