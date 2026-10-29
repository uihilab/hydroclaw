# Agent skills

Each `hydro-*/SKILL.md` is a short procedure an agent reads when a task needs it. Every study links all of them (`.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.gemini/skills/`); the agent always sees each name and description, so descriptions stay one sentence.

Skills do not compute. Each one names the method-graph capabilities it routes to (`## Tools`), how to choose between methods (`## Choosing a method`, with keys in `compute/references.bib`), the data requirements and assumption checks, what to report, and domain pitfalls. Methods the graph cannot run yet are listed under "No tool yet"; the agent fills those through source registration and validation (step 4 of the project instructions), not by writing the method itself.

| Group | Skills |
|---|---|
| Data | hydro-fetch-usgs, hydro-fetch-noaa, hydro-fetch-nldas, hydro-fetch-aorc, hydro-fetch-era5, hydro-fetch-chirps |
| Analysis | hydro-frequency-analysis, hydro-trend-statistics, hydro-streamflow-analysis, hydro-drought-indices, hydro-precip-evaluation, hydro-spectral-intermittency, hydro-et-estimation, hydro-bias-correction, hydro-forecasting, hydro-tides-sea-level, hydro-ocean-physics, hydro-water-quality |
| Spatial and figures | hydro-spatial, hydro-remote-sensing, hydro-maps-output, hydro-time-series-plots |
| Writing and review | hydro-paper-writing, hydro-paper-reviewer, hydro-analysis-replication |

Format: frontmatter with `name` and `description` only; 40–80 lines. Every capability, method, skill id and reference key must exist in `compute/graph`, `compute/skills` or `compute/references.bib`.
