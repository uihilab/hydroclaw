---
name: waterquality.flow_adjust
description: Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests (Water quality).
---

# Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests

`waterquality.flow_adjust` · Water quality · Water-quality trends (WRTDS, flow-adjusted Kendall, censored data). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `series<$t,$s>[$v]:residual`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `span` | number | `0.5` | LOWESS smoothing span |
| `log` | boolean | `true` |  |

## Methods

### LOWESS flow adjustment (`wq.flow_adjust.lowess`)
Smooth ln(concentration) against ln(discharge) with LOWESS (span about 0.5); the residuals are the flow-adjusted concentrations, to be tested for trend with the (seasonal) Kendall test.
- References: Hirsch1991 (Hirsch, R. M., Alexander, R. B., & Smith, R. A. (1991). Selection of methods for the detection and estimation of trends in water quality. Water Resources Research, 27(5), 803-813.); Helsel2020 (Helsel, D. R., Hirsch, R. M., Ryberg, K. R., Archfield, S. A., & Gilroy, E. J. (2020). Statistical methods in water resources. U.S. Geological Survey Techniques and Methods, book 4, chap. A3.)
- Implementations: `python:statsmodels.nonparametric.smoothers_lowess.lowess`, `r:stats::lowess`
- Validation sources: cross_implementation: statsmodels lowess versus R stats::lowess
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Log-linear regression flow adjustment (`wq.flow_adjust.loglinear`)
Regress ln(concentration) on ln(discharge) by least squares; the residuals are the flow-adjusted concentrations.
- Assumes Log concentration is approximately linear in log discharge, with near-normal residuals: checked by `stats.normality`
- References: Helsel2020 (Helsel, D. R., Hirsch, R. M., Ryberg, K. R., Archfield, S. A., & Gilroy, E. J. (2020). Statistical methods in water resources. U.S. Geological Survey Techniques and Methods, book 4, chap. A3.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels OLS versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 61 analyses that take any series.
