---
name: eval.product.categorical
description: Categorical detection skill of a product against reference observations (POD, FAR, CSI, frequency bias, HSS) (Hydroclimatology and land–atmosphere).
---

# Categorical detection skill of a product against reference observations (POD, FAR, CSI, frequency bias, HSS)

`eval.product.categorical` · Hydroclimatology and land–atmosphere · Evaluation of gridded, satellite and reanalysis products against stations. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- In `obs`: `$k<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number | `1` | Event threshold, e.g. 1 mm d-1 for rain days |

## Methods

### 2×2 contingency scores (POD, FAR, CSI, frequency bias, HSS) (`eval.contingency`)
Use when: Rain/no-rain detection skill.

Classify each paired value as event or non-event at the threshold; count hits, misses, false alarms and correct negatives; POD = hits/(hits + misses), FAR = false alarms/(hits + false alarms), CSI = hits/(hits + misses + false alarms), frequency bias and Heidke skill score.
- References: JolliffeStephenson2012 (Jolliffe, I. T., & Stephenson, D. B. (Eds.). (2012). Forecast verification: A practitioner's guide in atmospheric science (2nd ed.). Wiley.); Ebert2007 (Ebert, E. E., Janowiak, J. E., & Kidd, C. (2007). Comparison of near-real-time precipitation estimates from satellite observations and numerical models. Bulletin of the American Meteorological Society, 88(1), 47–64.)
- Implementations: `python:xskillscore.Contingency`, `r:verification::verify`
- Validation sources: cross_implementation: xskillscore versus R verification
- Runs: library script `python/eval.contingency.py`, tested: 2026-11-09, through the runner: GHCN-D USW00012916 and USW00012930 against gridMET extracted at the gauges (Hydro-precip_intercomp), 2020-2026, threshold 1 mm, 4,870 pairs; counts and scores equal a direct count (286 hits, 953 misses, 765 false alarms, 2,866 correct negatives). The low skill reflects that study's gridMET file, which is faulty (mean 0.86 mm/day, 0 mm on 2021-08-29)

### Volumetric contingency indices (VHI, VFAR, VMI, VCSI) (`eval.volumetric`)
Weight each contingency category by the precipitation amounts involved: volumetric hit index, volumetric false alarm ratio, volumetric miss index and volumetric critical success index, computed above the threshold.
- References: AghaKouchak2013 (AghaKouchak, A., & Mehran, A. (2013). Extended contingency table: Performance metrics for satellite observations and climate model simulations. Water Resources Research, 49(10), 7144–7149.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Checks
- State the event `threshold`; when detection matters, test 0.1 and 10 mm d-1 as well.

## Reporting
- POD, FAR, CSI, frequency bias and HSS at the stated threshold, per product, domain and season.

## Pitfalls
- A day-boundary mismatch turns timing offsets into misses and false alarms; check scores at 2–3-day or monthly totals.
- CSI depends on the event base rate; report frequency bias and HSS alongside it.
