# Example: compound flooding at three Gulf of Mexico estuaries

This study is the case study of the HydroClaw paper. It asks how large storm-surge extremes are at three estuaries of the northern Gulf of Mexico, how strongly they depend on the discharge of the rivers that enter them, and which storms produce them, over 1990–2023.

| Estuary | NOAA tide gauge | USGS streamgage |
|---|---|---|
| Galveston Bay | 8771450 | 08066500 (Trinity River) |
| Pensacola Bay | 8729840 | 02375500 (Escambia River) |
| Apalachicola Bay | 8728690 | 02359170 (Apalachicola River) |

Each estuary is one question: skew surge from hourly water levels and tidal predictions, annual maxima and generalized extreme value return levels, tail dependence and lagged correlation with daily discharge, compound days, seasonality, and the tropical cyclones (HURDAT2) behind each event. A synthesis question draws the figures that compare the estuaries, with a map of the study area and an overview of the data.

## The two instances

The same study was created twice from the coastal storm-surge workflow and given to two agents under the same requests:

| Folder | Agent and model | Estuary questions | Synthesis question |
|---|---|---|---|
| [codex-gpt-6.1-sol](codex-gpt-6.1-sol) | Codex, GPT-6.1 Sol, medium effort | q1 Galveston, q2 Pensacola, q4 Apalachicola | q3 (figures written by the agent) |
| [antigravity-gemini-4-argon](antigravity-gemini-4-argon) | Antigravity, Gemini 4 Argon, low effort | q1 Galveston, q2 Pensacola, q3 Apalachicola | q4 (figures drawn by the `hydro-plot-compare` skill) |

The requests, token use, runs, and failures of each instance are in [records/midtier-codex-2026-10-29.md](records/midtier-codex-2026-10-29.md) and [records/midtier-antigravity-2026-10-29.md](records/midtier-antigravity-2026-10-29.md); the attempts with the cheapest models are in [records/attempts-2026-10-29.md](records/attempts-2026-10-29.md).

Two differences between the instances are reported in the paper and should be kept in mind when reading their outputs. At Galveston, the Antigravity script measured annual coverage by counting tidal cycles and kept 13 of 34 years, without 2008 (Hurricane Ike); the recipe now defines coverage as the share of hourly observations in a year. The tail-dependence estimates of the Codex instance lie outside their own 95% intervals, which points to an error in that script.

## What each folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG), and a `README.md` and `question.json` with the question's scope and what each step reads and writes.
- `.hydroclaw/questions/`: the plan of each question. `.hydroclaw/scripts/`: the scripts the agent wrote for the plans. `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs). `.hydroclaw/pipelines/`: the record of each pipeline run. `.hydroclaw/usage.jsonl`: the tokens of every request to the agent.
- `Data/<request>/dataset.json`: the request (source, station, product, period), the version retrieved with file checksums, the tool that retrieved it, and the questions that use it.
- `Reporting/paper/`: the facts sheet built from the run records (`facts.md`, `facts.json`) and the manuscript skeleton. In the Codex instance, the study area and data section was drafted by the agent; the other sections were left to the author.

## Running it

The downloaded data are not included (about 260 MB per instance). Each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add an instance folder with **Existing Workspace** on the Studies page, then run each question's plan from the study page. The scripts and plans are already in place, so no request to an agent is needed; the per-estuary plans take about two minutes each, data retrieval included.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
