---
name: eval.product.continuous
description: Continuous error statistics of a product against reference observations (bias, RMSE, correlation, KGE) (Hydroclimatology and land–atmosphere).
---

# Continuous error statistics of a product against reference observations (bias, RMSE, correlation, KGE)

`eval.product.continuous` · Hydroclimatology and land–atmosphere · Evaluation of gridded, satellite and reanalysis products against stations. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- In `obs`: `$k<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `season` | string |  |  |

## Methods

### Bias, relative bias, MAE, RMSE and correlation (`eval.error_stats`)
Use when: Every evaluation, per site, cell and season.

Pair product and reference values at common sites and times; compute mean error, relative bias, mean absolute error, root-mean-square error and Pearson correlation per site and overall.
- References: JolliffeStephenson2012 (Jolliffe, I. T., & Stephenson, D. B. (Eds.). (2012). Forecast verification: A practitioner's guide in atmospheric science (2nd ed.). Wiley.); Ebert2007 (Ebert, E. E., Janowiak, J. E., & Kidd, C. (2007). Comparison of near-real-time precipitation estimates from satellite observations and numerical models. Bulletin of the American Meteorological Society, 88(1), 47–64.)
- Implementations: `python:xskillscore.rmse`, `python:xskillscore.me`, `r:hydroGOF::rmse`, `r:hydroGOF::pbias`
- Validation sources: cross_implementation: xskillscore versus hydroGOF
- Runs: package call `hydroGOF::gof`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs area-scaled 01668000 monthly flow; MAE equals numpy (3451.2)

### Kling–Gupta efficiency and its components (`eval.kge`)
Use when: Separating correlation, bias and variability errors.

Compute correlation r, bias ratio β (mean ratio) and variability ratio γ (ratio of coefficients of variation); KGE' = 1 − sqrt((r − 1)² + (β − 1)² + (γ − 1)²).
- References: Gupta2009 (); Kling2012 (Kling, H., Fuchs, M., & Paulin, M. (2012). Runoff conditions in the upper Danube basin under an ensemble of climate change scenarios. Journal of Hydrology, 424–425, 264–277.)
- Implementations: `r:hydroGOF::KGE`, `python:hydroeval.evaluator`
- Validation sources: cross_implementation: hydroGOF versus hydroeval
- Runs: package call `hydroGOF::KGE`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs area-scaled 01668000 monthly flow; MAE equals numpy (3451.2)

## Not in the graph yet
- Taylor diagram (no method id proposed); its statistics (standard deviation ratio, centred RMS difference, correlation) come from `eval.error_stats` outputs.

## Reporting
- Per product, domain and season: n pairs, mean bias (mm d-1), relative bias (%), MAE, RMSE, r, and KGE with r, β and γ.

## Pitfalls
- A point gauge is not a grid-cell average; representativeness error inflates RMSE for coarse products, especially for convective rain.
- Pooled scores are dominated by wet regions and a few large events; report scores by domain and season.
- Products that ingest the reference gauges are not independent of them (see the dataset notes); say so, or hold out stations.
