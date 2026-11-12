---
name: stats.quantile_regression
description: Quantile regression (trends or covariate effects by quantile) (Statistics).
---

# Quantile regression (trends or covariate effects by quantile)

`stats.quantile_regression` · Statistics · Hypothesis tests: two-sample, unit root, field significance, quantile regression. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- In `covariate`: `series<*,*>[$w] (optional)`
- Out `file`: `table<static,$s>[$v]:trend`
- Out `fit`: `model<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `quantiles` | number[] | `[0.1,0.5,0.9]` |  |
| `ci_method` | string (rank, bootstrap, kernel) | `"rank"` |  |

## Methods

### Linear quantile regression (Koenker-Bassett) (`quantreg.koenker_bassett`)
For each quantile tau minimize the sum of asymmetrically weighted absolute residuals (check loss) of value on time or covariate by linear programming; confidence intervals by rank-test inversion (or bootstrap for large samples); slopes per quantile are reported as quantile trends.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: KoenkerBassett1978 (Koenker, R., & Bassett, G. (1978). Regression quantiles. Econometrica, 46(1), 33–50.); Koenker2005 (Koenker, R. (2005). Quantile regression. Cambridge University Press.)
- Implementations: `r:quantreg::rq`, `python:statsmodels.regression.quantile_regression.QuantReg`
- Validation sources: published: Koenker (2005) Engel food-expenditure example (quantreg::engel) coefficients; cross_implementation: statsmodels QuantReg versus quantreg::rq point estimates on quantreg::engel
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 20 values: checked by `qaqc.completeness`
