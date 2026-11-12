---
name: trend.linear_ar
description: Linear trend with autocorrelated (AR) errors and its confidence interval (Connectivity).
---

# Linear trend with autocorrelated (AR) errors and its confidence interval

`trend.linear_ar` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `ar_order` | integer | `1` |  |
| `remove_seasonal` | boolean | `true` |  |

## Methods

### Linear trend by generalized least squares with AR(1) errors (`trend.gls_ar1`)
Remove the mean seasonal cycle when requested; fit value = a + b·t with AR(p) errors by maximum likelihood; report b and its 95 % confidence interval from the error model.
- References: Zervas2009sltrends (Zervas, C. (2009). Sea level variations of the United States 1854–2006. NOAA Technical Report NOS CO-OPS 053.)
- Implementations: `python:statsmodels.regression.linear_model.GLSAR`, `r:nlme::gls`
- Validation sources: published: NOAA CO-OPS relative sea level trends (station trends with 95 % CI)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Residuals approximately normal: checked by `stats.normality`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Reporting
- Sea-level rates in mm yr-1 with 95 % intervals, the period and the datum.

## Pitfalls
- Sea-level trends over short windows alias the 18.6-year nodal cycle and interannual variability; give the period with every rate.
