# Benchmark: HydroClaw versus the same agents without it

Each run is one task (one workflow over a list of sites), done by one agent, in one HydroClaw project, scored cell by cell against published reference values. Every run goes through HydroClaw: the project appears in the sidebar, the session is started by the same code the chat uses, and HydroClaw meters its tokens and records its analyses.

## Workflows and tasks

| Workflow | Task | Sites | Published reference | Inputs given to the agent |
|---|---|---|---|---|
| Hydrologic signatures | `camels-signatures` | 30 CAMELS basins | `camels_hydro.txt` (Addor et al., 2017) | USGS daily flow and Daymet forcing per basin, basin areas |
| Flood frequency | `b17c-maine` | 30 Maine gages | EMA at-station quantiles, USGS SIR 2020-5092 Table 1.4 | NWIS annual peaks |
| Drought | `spi-nclimdiv` | 12 climate divisions, 1991–2020 | NOAA nClimDiv SPI-3 and SPI-12 | nClimDiv monthly precipitation |
| Reference ET | `et0-agrimet` | 12 AgriMet stations, 2022 | AgriMet ASCE grass ETos, monthly totals | AgriMet daily weather (ET columns removed), station metadata |
| Paper reproduction | `hs-*` (7 tasks) | domain means | tables of the AORC/NLDAS-3 paper | domain-mean series, the study's code without results |

**Method coverage** (`cov-<method id>`, 42 tasks). One task per method of the method graph (`compute/graph`) that has a fixture: the prompt names the method and its capability, never a package. `prepare_coverage.py` (Benchmark → Data → Method coverage) writes `<inputs.coverage>/<method>/case.json` and the inputs, and `<bench_references>/coverage/<method>/expected.csv`. Reference values are published (Coles 2001, FAO-56, Benson–Krause, NOAA CO-OPS constituents, predictions and datums, CPC Niño 3.4 and ONI, NDBC WVHT/DPD, USGS drainage areas), TEOS-10 check values, or computed with the reference implementation the graph names (`coverage_reference.R`, private R library) on agency data; `case.json` records which (`source_kind`).

Each task is a JSON file in `tasks/<workflow>/`: `prompt` and `context` (with `{inputs.<key>}`, `{sites}` and `{repo}` placeholders), `output` (file, columns), `reference` (file, keys, `siteKey`, optional `filter`, `exact`, `dates`, per-column `tolerance`), optional `repo` (a repository copied without its results). Add workflows the same way.

## Arms and conditions

| Arm | Model | HydroClaw tools and instructions | Can write and run its own code |
|---|---|---|---|
| `claude-scaffold` | Claude | yes | no (Bash, Write and Edit are off) |
| `claude-control` | Claude | no | yes (Claude Code's own tools) |
| `endpoint-scaffold` | saved custom endpoint (lab model) | yes | no |
| `endpoint-control` | saved custom endpoint | no | yes (`run_python`, executed by HydroClaw's runner) |

All arms: no web access (inputs are local), no subagents, no questions to the user; same prompt and inputs. `cold`: the user's HydroClaw library is set aside, so missing capabilities must be built (from established packages or the study's code). `warm`: the library holds what a cold run of the same arm built, if that run reproduced at least 95 % of the cells. The library is restored after every run (or at the next backend start).

## Running (in HydroClaw)

Open **Benchmark** in the sidebar (under Hydro Literature).

1. **Setup**: folders for downloaded inputs, for published references (never mentioned to agents), the HydroSuite paths, the runs folder, the Claude model and the custom endpoint id. Save.
2. **Data**: choose workflows and press Download; the server fetches inputs and references, picks the sites, and shows the log. For signatures, first download `basin_timeseries_v1p2_metForcing_obsFlow.zip` (3.4 GB) from <https://zenodo.org/records/15529996> and give its path.
3. **Tasks**: Check verifies every task's inputs, references and repository copy and says what is missing.
4. **Run**: choose tasks, arms, empty (cold) or learned (warm) library, and repetitions; Queue. Runs go one at a time; each appears in the sidebar as a project with its session, and progress shows in the view.
5. **Results**: the summary table updates as runs finish; Figure writes `comparison.png/.pdf` (also to `manuscript/figures/`).

Each run's folder (`<runs folder>/<batch>/<task>__<arm>__<condition>__rN/`) holds the project and `_harness/` (prompt, `run.json`, the library state after the run). All runs are appended to `<runs folder>/results.jsonl`. Settings are saved to `experiments/config.json` (not committed).

## Scoring

Output rows are matched to reference rows on key columns (gauge ids compare without leading zeros); a numeric cell passes within the task's tolerance (default 1 % or 0.001; signatures 2 %; Bulletin 17C 2 %, the published flows have three significant figures; SPI ±0.05; ET 3 %). A run reproduces a task when ≥95 % of cells pass. Per run: cells reproduced, maximum relative error, first mismatches, weighted tokens (input + output + cache writes + 0.1 × cache reads), cost, turns, tool calls, wall time, HydroClaw run records, skills built.

Claude arms run with permissions bypassed inside each run's project folder (control arms can run shell commands there).
