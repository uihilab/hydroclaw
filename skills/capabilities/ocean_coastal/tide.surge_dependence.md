---
name: tide.surge_dependence
description: Tide-surge interaction test (dependence of skew surge on predicted high water) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tide-surge interaction test (dependence of skew surge on predicted high water)

`tide.surge_dependence` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<event,$s>[skew_surge,tidal_prediction]`
- Out `file`: `table<static,$s>[skew_surge]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `alpha` | number | `0.05` |  |

## Methods

### Kendall rank correlation of skew surge with predicted high water (`surge_dependence.kendall`)
Compute Kendall's tau between skew surge and predicted high water over all tidal cycles (or the upper tail) and its p-value; a significant tau rejects tide-surge independence.
- References: Williams2016 (Williams, J., Horsburgh, K. J., Williams, J. A., & Proctor, R. N. F. (2016). Tide and skew surge independence: New insights for flood risk. Geophysical Research Letters, 43(12), 6410–6417.)
- Implementations: `python:scipy.stats.kendalltau`, `r:stats::cor.test`
- Validation sources: cross_implementation: scipy.stats.kendalltau versus R stats::cor.test(method='kendall')
- Runs: package call `scipy.stats.kendalltau`, tested: 2026-11-08, generic caller through the runner: Galveston skew surge and tidal prediction per cycle, 1990-2023 (Gulf case study)

## Where its data come from and go
- Fed by: `tide.skew_surge` (Skew surge per tidal cycle)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
