---
name: transform.deseasonalize
description: Remove the seasonal cycle (mean cycle, harmonic fit or STL) (Connectivity).
---

# Remove the seasonal cycle (mean cycle, harmonic fit or STL)

`transform.deseasonalize` · Connectivity · Climatologies, anomalies, standardization, detrending, deseasonalizing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<$t,$s>[$v]:deseasonalized`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (mean_cycle, harmonics, stl) | `"mean_cycle"` |  |
| `period` | integer |  |  |

## Methods

### STL decomposition (seasonal-trend decomposition by LOESS) (`deseasonalize.stl`)
Decompose into trend, seasonal and remainder components by iterated LOESS smoothing with the given period; return value minus the seasonal component.
- References: Cleveland1990stl (Cleveland, R. B., Cleveland, W. S., McRae, J. E., & Terpenning, I. (1990). STL: A seasonal-trend decomposition procedure based on loess. Journal of Official Statistics, 6(1), 3–73.)
- Implementations: `python:statsmodels.tsa.seasonal.STL`, `r:stats::stl`
- Validation sources: cross_implementation: statsmodels STL versus R stats::stl
- Runs: package call `statsmodels.tsa.seasonal.STL`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly flow 1991-2020, period 12

### Remove the mean seasonal cycle (`deseasonalize.mean_cycle`)
Subtract from each value the record mean of its calendar month (NOAA sea-level-trend convention).
- Implementations: `python:pandas.DataFrame.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
