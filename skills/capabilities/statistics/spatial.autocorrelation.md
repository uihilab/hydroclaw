---
name: spatial.autocorrelation
description: Global and local spatial autocorrelation (Moran's I) (Statistics).
---

# Global and local spatial autocorrelation (Moran's I)

`spatial.autocorrelation` · Statistics · Variograms, spatial interpolation and spatial autocorrelation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<static,stations>[$v]`
- In `sites`: `geometry<static,stations>[] (optional)`
- Out `file`: `table<static,region>[$v]:correlation`
- Out `local`: `table<static,stations>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `weights` | string (knn, distance_band, inverse_distance) | `"knn"` |  |
| `k` | integer | `8` |  |
| `permutations` | integer | `999` |  |
| `value_col` | string |  |  |

## Methods

### Global Moran's I (`moran.global`)
Build row-standardized spatial weights (k nearest neighbours or distance band); I is the weighted cross-product of deviations from the mean over their variance; inference by conditional permutation (or the normal approximation).
- References: Moran1950 (Moran, P. A. P. (1950). Notes on continuous stochastic phenomena. Biometrika, 37(1/2), 17–23.)
- Implementations: `python:esda.Moran`, `r:spdep::moran.test`
- Validation sources: cross_implementation: esda Moran versus spdep::moran.test on the Columbus data (spData::columbus)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Local Moran's I (LISA) (`moran.local`)
For each site compute the product of its standardized deviation and the spatially lagged deviations of its neighbours; conditional permutation gives pseudo p-values; sites are classed as high-high, low-low, high-low or low-high clusters.
- References: Anselin1995 (Anselin, L. (1995). Local indicators of spatial association—LISA. Geographical Analysis, 27(2), 93–115.)
- Implementations: `python:esda.Moran_Local`, `r:spdep::localmoran`
- Validation sources: cross_implementation: esda Moran_Local versus spdep::localmoran statistics (identical weights)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 23 analyses that take any series.
