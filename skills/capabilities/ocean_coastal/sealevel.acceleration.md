---
name: sealevel.acceleration
description: Sea-level acceleration from a quadratic fit (Physical oceanography, coastal hydrodynamics and sea level).
---

# Sea-level acceleration from a quadratic fit

`sealevel.acceleration` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[sea_level]`
- Out `file`: `table<static,$s>[sea_level]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `start` | string |  |  |
| `end` | string |  |  |
| `remove_seasonal` | boolean | `true` |  |
| `ar_order` | integer | `1` |  |

## Methods

### Quadratic fit with autocorrelated errors (`acceleration.quadratic_gls`)
Use when: Acceleration from monthly means.

Remove the mean seasonal cycle from monthly means; fit level = a + b·t + (c/2)·t² with time centred on the record midpoint and AR(1) errors by generalized least squares; acceleration is twice the quadratic coefficient, with its 95 % confidence interval from the error model.
- Assumes Residuals approximately normal: checked by `stats.normality`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: HoustonDean2011 (Houston, J. R., & Dean, R. G. (2011). Sea-level acceleration based on U.S. tide gauges and extensions of previous global-gauge analyses. Journal of Coastal Research, 27(3), 409–417.); ChurchWhite2011 (Church, J. A., & White, N. J. (2011). Sea-level rise from the late 19th to the early 21st century. Surveys in Geophysics, 32(4–5), 585–602.)
- Implementations: `python:statsmodels.regression.linear_model.GLSAR`, `r:nlme::gls`
- Validation sources: cross_implementation: statsmodels GLSAR versus R nlme::gls with corAR1
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Quadratic least-squares fit (`acceleration.quadratic_ols`)
Use when: Acceleration from annual means.

Fit level = a + b·t + (c/2)·t² to annual (or deseasonalized monthly) means by ordinary least squares with time centred on the record midpoint; acceleration is twice the quadratic coefficient.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: ChurchWhite2011 (Church, J. A., & White, N. J. (2011). Sea-level rise from the late 19th to the early 21st century. Surveys in Geophysics, 32(4–5), 585–602.)
- Implementations: `python:numpy.polyfit`, `r:stats::lm`
- Validation sources: cross_implementation: numpy.polyfit versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Residuals approximately normal: checked by `stats.normality`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `noaa-coops-msl-monthly`, dataset `psmsl-rlr-monthly`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `sealevel.vlm.adjust` (Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion), `sealevel.extremes.still_water` (Extreme still-water levels from monthly extremes (exceedance probability levels))
- Also accepted by 21 analyses that take any series.
