---
name: sediment.rating_curve
description: Suspended-sediment rating curve and daily sediment concentration and load (Water quality).
---

# Suspended-sediment rating curve and daily sediment concentration and load

`sediment.rating_curve` · Water quality · Sediment rating curves and surrogate regressions. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[suspended_sediment_concentration]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `series<daily,$s>[suspended_sediment_concentration,constituent_load]:prediction`
- Out `model`: `model<static,$s>[suspended_sediment_concentration]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `by_season` | boolean | `false` |  |

## Methods

### Log-log rating curve with Duan smearing correction (`wq.sed.loglog_smearing`)
Use when: Default sediment rating curve.

Regress log suspended-sediment concentration on log discharge by least squares; predict daily concentration from daily discharge and multiply the retransformed value by Duan's smearing factor (mean of exponentiated residuals); daily load is concentration times discharge.
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- References: Duan1983 (Duan, N. (1983). Smearing estimate: A nonparametric retransformation method. Journal of the American Statistical Association, 78(383), 605-610.); Helsel2020 (Helsel, D. R., Hirsch, R. M., Ryberg, K. R., Archfield, S. A., & Gilroy, E. J. (2020). Statistical methods in water resources. U.S. Geological Survey Techniques and Methods, book 4, chap. A3.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Log-log rating curve with Ferguson parametric bias correction (`wq.sed.ferguson`)
Use when: Log residuals are normal.

Fit the log-log rating curve by least squares; retransform predictions with the lognormal correction factor exp(2.65 s2) for base-10 logs (exp(s2/2) for natural logs), where s2 is the residual variance.
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Ferguson1986 (Ferguson, R. I. (1986). River loads underestimated by rating curves. Water Resources Research, 22(1), 74-76.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Power-law rating curve by nonlinear least squares (`wq.sed.nls_power`)
Use when: Avoiding retransformation by fitting in arithmetic space.

Fit C = a Q^b directly in arithmetic space by nonlinear least squares (no retransformation bias), starting from the log-log estimates.
- References: Asselman2000 (Asselman, N. E. M. (2000). Fitting and interpretation of sediment rating curves. Journal of Hydrology, 234(3-4), 228-248.)
- Implementations: `python:scipy.optimize.curve_fit`, `r:stats::nls`
- Validation sources: cross_implementation: scipy curve_fit versus R stats::nls
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- At least 20 values: checked by `qaqc.completeness`

## Reporting
- Model and smearing or bias-correction factor, with R2 and standard error.

## Pitfalls
- Retransforming log regressions without smearing or a bias correction underestimates loads.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, dataset `wqp-samples-site`, dataset `wqp-samples-region`, dataset `usgs-samples`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 66 analyses that take any series.
