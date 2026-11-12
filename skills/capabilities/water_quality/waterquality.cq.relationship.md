---
name: waterquality.cq.relationship
description: Concentration-discharge relationship: power-law slope, variability ratio, breakpoints (Water quality).
---

# Concentration-discharge relationship: power-law slope, variability ratio, breakpoints

`waterquality.cq.relationship` · Water quality · Concentration-discharge relationships and storm hysteresis. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `table<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `by_season` | boolean | `false` |  |
| `min_samples` | integer | `20` |  |

## Methods

### Power-law C-Q slope by log-log least squares (`wq.cq.loglog_ols`)
Use when: Chemostatic, dilution or enrichment behaviour from the C-Q slope.

Pair each sample with the daily discharge of its date; regress ln(concentration) on ln(discharge) by ordinary least squares; report the slope b (b near 0 chemostatic, b < 0 dilution, b > 0 enrichment), intercept, R2 and standard error.
- Assumes Log concentration is approximately linear in log discharge, with near-normal residuals: checked by `stats.normality`
- References: Godsey2009 (Godsey, S. E., Kirchner, J. W., & Clow, D. W. (2009). Concentration-discharge relationships reflect chemostatic characteristics of US catchments. Hydrological Processes, 23(13), 1844-1864.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels OLS versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Coefficient-of-variation ratio CVc/CVq with the C-Q slope (`wq.cq.cv_ratio`)
Use when: With the C-Q slope, to separate chemostatic from chemodynamic export.

Compute the coefficients of variation of paired concentrations and discharges; their ratio CVc/CVq together with the log-log slope classifies export as chemostatic (low ratio, slope near 0) or chemodynamic.
- References: Thompson2011 (Thompson, S. E., Basu, N. B., Lascurain, J., Aubeneau, A., & Rao, P. S. C. (2011). Relative dominance of hydrologic versus biogeochemical factors on solute export across impact gradients. Water Resources Research, 47, W00J05.); Musolff2015 (Musolff, A., Schmidt, C., Selle, B., & Fleckenstein, J. H. (2015). Catchment controls on solute export. Advances in Water Resources, 86, 133-146.)
- Implementations: `python:scipy.stats.variation`, `r:stats::sd`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Segmented (broken-stick) log-log C-Q regression (`wq.cq.segmented`)
Use when: The C-Q slope changes between low and high flows.

Fit ln(concentration) against ln(discharge) as a continuous piecewise-linear model with one breakpoint estimated iteratively (Muggeo); report slopes below and above the breakpoint and its discharge, as in the low-flow/high-flow C-Q typology.
- References: Moatar2017 (Moatar, F., Abbott, B. W., Minaudo, C., Curie, F., & Pinay, G. (2017). Elemental properties, hydrology, and biology interact to shape concentration-discharge curves for carbon, nutrients, sediment, and major ions. Water Resources Research, 53(2), 1270-1287.); Muggeo2003 (Muggeo, V. M. R. (2003). Estimating regression models with unknown break-points. Statistics in Medicine, 22(19), 3055-3071.)
- Implementations: `r:segmented::segmented`, `python:piecewise_regression.Fit`
- Validation sources: cross_implementation: R segmented versus piecewise-regression (both implement Muggeo's iterative method)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- At least 20 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
