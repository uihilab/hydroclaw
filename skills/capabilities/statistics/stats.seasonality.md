---
name: stats.seasonality
description: Seasonal timing of events (monthly occurrence, mean date and concentration) (Statistics).
---

# Seasonal timing of events (monthly occurrence, mean date and concentration)

`stats.seasonality` · Statistics · statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:seasonality`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `thresholds` | array |  |  |

## Methods

### Monthly occurrence and circular seasonality statistics (`seasonality.circular`)
Count events by calendar month; express each event date as an angle on the annual circle and compute the mean date of occurrence and the concentration of occurrence (the mean resultant length, from 0 for events spread evenly through the year to 1 for events on a single date).
- References: Burn1997 (Burn, D. H. (1997). Catchment similarity for regional flood frequency analysis using seasonality measures. Journal of Hydrology, 202(1-4), 212-230.)
- Implementations: `python:pandas.DataFrame.groupby`, `python:scipy.stats.circmean`
- Runs: library script `python/seasonality.circular.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

## Checks
- Day of year maps to an angle on a 365-day circle; when days are weighted by amount, at least five days with non-zero weight are needed.

## Pitfalls
- A circular mean date with low concentration R (near 0) carries little information; report R alongside the mean day of year.
