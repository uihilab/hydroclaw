---
name: frequency.flood.regression
description: Regional regression of flood quantiles on basin characteristics (ungaged estimation) (Land hydrology).
---

# Regional regression of flood quantiles on basin characteristics (ungaged estimation)

`frequency.flood.regression` · Land hydrology · Flood frequency: at-site, low outliers, regional, regression, non-stationary. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<static,*>[discharge]:return_levels`
- In `attributes`: `table<static,stations>[]:attributes`
- In `targets`: `table<static,*>[]:attributes (optional)`
- Out `file`: `table<static,stations>[discharge]:prediction`
- Out `model`: `model<static,stations>[discharge]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `return_periods` | number[] | `[2,10,100]` |  |
| `predictors` | string[] | `["drainage_area"]` |  |
| `log_transform` | boolean | `true` |  |

## Methods

### Ordinary least-squares regression of log quantiles on log basin characteristics (`regress.ols_log`)
Regress log10 of each T-year quantile on log10 drainage area and other basin characteristics by OLS; report coefficients, standard error of prediction and leave-one-out errors; predict at target sites.
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: StedingerTasker1985 (Stedinger, J. R., & Tasker, G. D. (1985). Regional hydrologic analysis: 1. Ordinary, weighted, and generalized least squares compared. Water Resources Research, 21(9), 1421–1432.)
- Implementations: `python:statsmodels.regression.linear_model.OLS`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels OLS versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Generalized least-squares regional regression (Stedinger-Tasker) (`regress.gls_stedinger_tasker`)
Build the error covariance from model error plus sampling error that depends on record lengths, concurrent record and cross-correlation of annual peaks; estimate the model-error variance and coefficients iteratively by GLS; report average variance of prediction.
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: StedingerTasker1985 (Stedinger, J. R., & Tasker, G. D. (1985). Regional hydrologic analysis: 1. Ordinary, weighted, and generalized least squares compared. Water Resources Research, 21(9), 1421–1432.); TaskerStedinger1989 (Tasker, G. D., & Stedinger, J. R. (1989). An operational GLS model for hydrologic regression. Journal of Hydrology, 111(1–4), 361–375.)
- Implementations: `python:statsmodels.regression.linear_model.GLS`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Residuals approximately normal: checked by `stats.normality`

## Where its data come from and go
- Fed by: `frequency.flood.annual` (At-site flood frequency from annual peaks), `frequency.flood.nonstationary` (Non-stationary flood frequency: magnification factors and design-life risk), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5))
- Also accepted by 25 analyses that take any series.
