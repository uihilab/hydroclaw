---
name: waterquality.surrogate_regression
description: Continuous concentration from a sensor surrogate (turbidity, specific conductance) by regression on samples (Water quality).
---

# Continuous concentration from a sensor surrogate (turbidity, specific conductance) by regression on samples

`waterquality.surrogate_regression` · Water quality · Sediment rating curves and surrogate regressions. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `surrogate`: `series<subdaily,$s>[$w]`
- In `flow`: `series<subdaily,$s>[discharge] (optional)`
- Out `file`: `series<subdaily,$s>[$v]:prediction`
- Out `model`: `model<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_time_offset_min` | integer | `30` | Maximum time between sample and sensor value when pairing |

## Methods

### Turbidity (or conductance) surrogate regression with smearing (`wq.surrogate.ols_log`)
Pair each sample with the sensor value nearest in time (within the offset limit); regress log concentration on log surrogate; apply to the continuous sensor record and retransform with Duan's smearing factor; report model statistics and prediction intervals.
- References: Rasmussen2009 (Rasmussen, P. P., Gray, J. R., Glysson, G. D., & Ziegler, A. C. (2009). Guidelines and procedures for computing time-series suspended-sediment concentrations and loads from in-stream turbidity-sensor and streamflow data. U.S. Geological Survey Techniques and Methods, book 3, chap. C4.); Duan1983 (Duan, N. (1983). Smearing estimate: A nonparametric retransformation method. Journal of the American Statistical Association, 78(383), 605-610.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Multiple regression on surrogate and discharge (`wq.surrogate.mlr_discharge`)
As the single-surrogate model, adding log discharge as a second explanatory variable when it is significant and reduces the model standard error.
- References: Rasmussen2009 (Rasmussen, P. P., Gray, J. R., Glysson, G. D., & Ziegler, A. C. (2009). Guidelines and procedures for computing time-series suspended-sediment concentrations and loads from in-stream turbidity-sensor and streamflow data. U.S. Geological Survey Techniques and Methods, book 3, chap. C4.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- Residuals approximately normal: checked by `stats.normality`
- At least 20 values: checked by `qaqc.completeness`

## Reporting
- Model and smearing or bias-correction factor, with R2 and standard error.

## Pitfalls
- Retransforming log regressions without smearing or a bias correction underestimates concentrations and loads.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 65 analyses that take any series.
