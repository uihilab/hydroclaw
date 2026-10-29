# Q3: Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?

Places: 8771450, 8729840, 8728690, 08066500, 02375500, 02359170, galveston_bay, pensacola_bay, apalachicola_bay. Period: 1990-01-01 to 2023-12-31. Units: US customary.

## Data

- none of its own

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| surge_comparison | Surge return levels and 95% confidence intervals | question q1, question q2, question q4 | `Analysis/q3/surge_comparison` |
| dependence_comparison | Daily joint observations and annual componentwise AND/OR return periods with saved 95% intervals | question q1, question q2, question q4 | `Analysis/q3/dependence_comparison` |
| timing_comparison | Lag correlations and seasonal occurrence with existing confidence intervals | question q1, question q2, question q4 | `Analysis/q3/timing_comparison` |
| event_comparison | Attributed extreme-event timeline and cross-estuary event table | question q1, question q2, question q4 | `Analysis/q3/event_comparison` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q3/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | — | `Analysis/q3/data_overview` |
