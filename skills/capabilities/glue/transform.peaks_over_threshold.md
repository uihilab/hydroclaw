---
name: transform.peaks_over_threshold
description: Peaks over threshold with declustering (Connectivity).
---

# Peaks over threshold with declustering

`transform.peaks_over_threshold` · Connectivity · Extreme-value sampling (block maxima and minima, peaks over threshold). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `events<event,$s>[$v]:pot`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number |  |  |
| `quantile` | number |  | Threshold as a quantile when threshold is omitted |
| `run_length` | string | `"3D"` | Minimum separation between independent clusters |

## Methods

### Peaks over threshold with run declustering (`pot.pyextremes`)
Select exceedances of the threshold; group exceedances separated by less than the run length into one cluster and keep its peak.
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:pyextremes.get_extremes`, `r:extRemes::decluster`
- Validation sources: cross_implementation: pyextremes versus extRemes::decluster runs method
- Runs: package call `pyextremes.get_extremes`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 daily flow 1991-2020, threshold = record 99th percentile
