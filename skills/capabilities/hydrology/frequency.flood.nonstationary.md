---
name: frequency.flood.nonstationary
description: Non-stationary flood frequency: magnification factors and design-life risk (Land hydrology).
---

# Non-stationary flood frequency: magnification factors and design-life risk

`frequency.flood.nonstationary` · Land hydrology · Flood frequency: at-site, low outliers, regional, regression, non-stationary. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<annual,$s>[discharge]:block_max`
- In `covariate`: `series<annual,*>[$w] (optional)`
- In `fit`: `model<static,$s>[discharge]:distribution (optional)`
- Out `file`: `table<static,$s>[discharge]:return_levels`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `design_life` | integer | `50` |  |
| `return_periods` | number[] | `[10,100]` |  |
| `decade_step` | integer | `10` |  |
| `reference_year` | integer |  |  |

## Methods

### Flood magnification and recurrence-reduction factors (log-linear trend in the mean) (`nsffa.magnification_ln2`)
Regress ln annual peaks on time by least squares; under a two-parameter lognormal model with constant variance, the decadal magnification factor is the ratio of the T-year flood a decade_step later to now, and the recurrence-reduction factor is the return period today of the flood that will be the T-year flood after decade_step years.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Vogel2011 (Vogel, R. M., Yaindl, C., & Walter, M. (2011). Nonstationarity: Flood magnification and recurrence reduction factors in the United States. Journal of the American Water Resources Association, 47(3), 464–474.)
- Implementations: `python:statsmodels.regression.linear_model.OLS`, `r:stats::lm`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Return period and design-life risk under non-stationarity (`nsffa.design_life_risk`)
From a time-varying distribution (input fit, e.g. from statistics.extremes.nonstationary, or the magnification model) compute annual exceedance probabilities of a design flood over the design life; risk is one minus the product of annual non-exceedance probabilities and the return period is the expected waiting time to first exceedance.
- References: SalasObeysekera2014 (Salas, J. D., & Obeysekera, J. (2014). Revisiting the concepts of return period and risk for nonstationary hydrologic extreme events. Journal of Hydrologic Engineering, 19(3), 554–568.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-peaks`, `frequency.flood.annual` (At-site flood frequency from annual peaks)
- Shared transforms that can prepare its input: `transform.block_maxima`
- Feeds: `frequency.flood.regression` (Regional regression of flood quantiles on basin characteristics (ungaged estimation))
- Also accepted by 22 analyses that take any series.
