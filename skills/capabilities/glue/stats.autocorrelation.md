---
name: stats.autocorrelation
description: Autocorrelation function and Ljung-Box test (Connectivity).
---

# Autocorrelation function and Ljung-Box test

`stats.autocorrelation` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `nlags` | integer | `10` |  |

## Methods

### Sample ACF with Ljung–Box test (`acf.ljungbox`)
Compute sample autocorrelations to nlags; Ljung–Box Q statistic against chi-squared with nlags degrees of freedom.
- References: LjungBox1978 (Ljung, G. M., & Box, G. E. P. (1978). On a measure of lack of fit in time series models. Biometrika, 65(2), 297–303.)
- Implementations: `python:statsmodels.stats.diagnostic.acorr_ljungbox`, `r:stats::Box.test`
- Validation sources: cross_implementation: statsmodels versus R stats::Box.test(type='Ljung-Box')
- Runs: package call `statsmodels.stats.diagnostic.acorr_ljungbox`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly mean flow 1991-2020 (360 months)
