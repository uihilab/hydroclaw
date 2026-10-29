# Q4: Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?

Places: 8771450, 8729840, 8728690, 08066500, 02375500, 02359170. Period: 1990-01-01 to 2023-12-31. Units: US customary.

## Data

- none of its own

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| fig_surge_levels | Skew-surge return levels with 95% intervals and the annual maxima, one panel per estuary on shared axes | question q1, question q2, question q3 | `Analysis/q4/fig_surge_levels` |
| fig_dependence | Tail dependence chi(u) with 95% intervals and the surge-discharge cross-correlation by lag, estuaries compared in each panel | question q1, question q2, question q3 | `Analysis/q4/fig_dependence` |
| fig_joint | Daily skew surge against discharge with the 95th and 99th percentile thresholds and the named storms of the joint extremes, one panel per estuary | question q1, question q2, question q3 | `Analysis/q4/fig_joint` |
| fig_seasonality | Monthly occurrence of surge extremes, discharge extremes and compound days, one panel per estuary | question q1, question q2, question q3 | `Analysis/q4/fig_seasonality` |
| fig_events | Timeline of compound days and surge maxima with their storms at each estuary | question q1, question q2, question q3 | `Analysis/q4/fig_events` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q4/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | question q1, question q2, question q3 | `Analysis/q4/data_overview` |
