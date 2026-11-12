---
name: dependence.lagged_correlation
description: Cross-correlation function over a range of lags (Statistics).
---

# Cross-correlation function over a range of lags

`dependence.lagged_correlation` · Statistics · Correlation, lagged and causal dependence, copulas. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `other`: `series<$t,*>[$w]`
- Out `file`: `table<static,$s>[$v,$w]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_lag` | integer | `12` |  |
| `prewhiten` | boolean | `true` |  |

## Methods

### Sample cross-correlation function (`ccf.sample`)
Compute the correlation between x(t+k) and y(t) for lags -max_lag..max_lag with the standard biased estimator; approximate 95 % limits ±1.96/sqrt(n) apply to white-noise series.
- References: Box2008 (Box, G. E. P., Jenkins, G. M., & Reinsel, G. C. (2008). Time series analysis: Forecasting and control (4th ed.). Wiley.)
- Implementations: `python:statsmodels.tsa.stattools.ccf`, `r:stats::ccf`
- Validation sources: cross_implementation: statsmodels ccf versus R stats::ccf (note opposite lag conventions)
- Runs: library script `r/ccf.sample.R`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

### Cross-correlation after pre-whitening (`ccf.prewhitened`)
Use when: Lagged response between autocorrelated series, without spurious correlation.

Fit an autoregressive model to the input series and filter both series with it (or each with its own model); the cross-correlation of the residuals is then tested against ±1.96/sqrt(n), avoiding spurious correlation from autocorrelation.
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Haugh1976 (Haugh, L. D. (1976). Checking the independence of two covariance-stationary time series: A univariate residual cross-correlation approach. Journal of the American Statistical Association, 71(354), 378–385.); Box2008 (Box, G. E. P., Jenkins, G. M., & Reinsel, G. C. (2008). Time series analysis: Forecasting and control (4th ed.). Wiley.)
- Implementations: `r:TSA::prewhiten`
- Validation sources: package_tests: TSA examples for prewhiten
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
