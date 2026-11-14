# Benchmark

**Benchmark** measures how well HydroClaw works. Each benchmark run gives one agent one workflow over its sites, in its own HydroClaw study, and scores the results against published reference values. *Scaffold* arms compute only through HydroClaw; *control* arms run the same agent without HydroClaw's tools, instructions, or skills. Comparing the two shows what the scaffold adds, in reproduced values, tokens, cost, and time.

## The page

The page is five numbered steps, top to bottom.

1. **Setup.** Folders and run settings: the benchmark inputs folder (downloaded data), the references folder (published values, never shown to agents), the method-coverage fixtures, the HydroSuite paths, the **Runs folder**, the **Claude model**, the **Custom endpoint id** (from Settings → **Agents** → custom endpoint), **Max turns**, and **Timeout (min)**. **Save** stores them; until then the step reads "Not saved yet".
2. **Data.** Choose the workflows to prepare: hydrologic signatures (CAMELS), flood frequency (Bulletin 17C, Maine), drought (SPI, nClimDiv), reference evapotranspiration (AgriMet), and method coverage. **Download** retrieves the inputs and references and shows a log. The CAMELS time series come from a separate 3.4 GB archive on Zenodo; enter its path when you choose CAMELS.
3. **Tasks.** **Check** validates the task definitions, grouped by workflow, with the number of sites in each. Tick the tasks to run.
4. **Run.** Choose the arms (Claude with HydroClaw, Claude with the scaffold off, a custom endpoint with HydroClaw, a custom endpoint with the scaffold off), the library condition (**Empty library (cold)** or **Learned library (warm)**), and the number of **Repetitions**, then **Queue N runs**. The step shows the run in progress, how many are queued, and the last finished runs with the share of values reproduced, tokens, and time.
5. **Results.** A table of finished runs by task, arm, and library: runs, cells, share reproduced, tokens, cost, minutes, turns, and links to the run records. **Figure** draws the comparison figure.

## How to run a benchmark

1. Fill in **Setup** and select **Save**.
2. Choose the workflows under **Data** and select **Download**.
3. Select **Check** under **Tasks**, and tick the tasks.
4. Under **Run**, choose arms, library conditions, and repetitions, then **Queue** the runs. The page refreshes every few seconds while they run.
5. When runs finish, read **Results** and select **Figure**.

Each run is an ordinary HydroClaw study, added to **Studies**, so you can open it and see its plan, runs, and records.

## Where things are stored

- Settings: `experiments/config.json` (defaults from `experiments/config.example.json`).
- Each run: `<Runs folder>/<batch>/<task__arm__condition__repetition>/project`.
- Scores: appended to `<Runs folder>/results.jsonl`. **Figure** writes `summary/summary.csv` and `comparison.png` and `.pdf`, and copies them to `manuscript/figures/`.

## Good to know

- **Download**, **Check**, and **Queue** need saved settings.
- Runs go one at a time.
- A warm run needs a cold run of the same arm that reproduced at least 95% of the values. Control arms have no warm runs.
- Endpoint arms need a custom endpoint id; Claude arms use the signed-in Claude.
- Web tools are off in every run, so agents cannot look up the published values.
- During a run, your skill library in `~/.hydroclaw` is set aside and restored afterwards, so runs neither use nor change it.
