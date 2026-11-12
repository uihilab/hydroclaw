---
name: downscale.bias_adjust
description: Bias adjustment and statistical downscaling of model output against observations (Hydroclimatology and land–atmosphere).
---

# Bias adjustment and statistical downscaling of model output against observations

`downscale.bias_adjust` · Hydroclimatology and land–atmosphere · Bias adjustment, statistical downscaling and climate-change signals from model ensembles. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]:simulated`
- In `obs`: `$k<$t,$s>[$v]`
- In `hist`: `$k<$t,$s>[$v]:simulated`
- Out `file`: `$k<$t,$s>[$v]:simulated`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `kind` | string (additive, multiplicative) | `"additive"` | Multiplicative for precipitation |
| `group` | string (time, time.month, time.season, time.dayofyear) | `"time.month"` |  |
| `nquantiles` | integer | `50` |  |
| `train_start` | string |  |  |
| `train_end` | string |  |  |

## Methods

### Empirical quantile mapping (`bc.eqm`)
Use when: Full-distribution correction in a stationary setting; not for projections, because EQM can change the model's climate-change signal (Cannon2015, Maraun2016).

Per group (e.g. calendar month), build empirical quantile functions of the historical simulation and the observations over the training period; map each simulated value through the simulated CDF to the observed quantile (additive or multiplicative adjustment factors interpolated between quantiles).
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Gudmundsson2012 (Gudmundsson, L., Bremnes, J. B., Haugen, J. E., & Engen-Skaugen, T. (2012). Technical note: Downscaling RCM precipitation to the station scale using statistical transformations – a comparison of methods. Hydrology and Earth System Sciences, 16(9), 3383–3390.); Maraun2016 (Maraun, D. (2016). Bias correcting climate change simulations – a critical review. Current Climate Change Reports, 2(4), 211–220.)
- Implementations: `python:xsdba.EmpiricalQuantileMapping`, `python:ibicus.debias.QuantileMapping`, `r:qmap::fitQmapQUANT`
- Validation sources: cross_implementation: xsdba versus qmap versus ibicus on the same training data; package_tests: xsdba adjustment tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Quantile delta mapping (trend-preserving) (`bc.qdm`)
Use when: Projections, when the model's change in each quantile must be preserved.

For each future value find its quantile in the future simulation's own window; apply the observed value at that quantile plus (or times) the model's change at that quantile between historical and future simulations, which preserves the model's quantile changes.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Cannon2015 (Cannon, A. J., Sobie, S. R., & Murdock, T. Q. (2015). Bias correction of GCM precipitation by quantile mapping: How well do methods preserve changes in quantiles and extremes? Journal of Climate, 28(17), 6938–6959.)
- Implementations: `python:xsdba.QuantileDeltaMapping`, `python:ibicus.debias.QuantileDeltaMapping`, `r:MBC::QDM`
- Validation sources: cross_implementation: xsdba versus MBC::QDM
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Detrended quantile mapping (`bc.dqm`)
Use when: Projections, when the model's mean trend must be preserved.

Remove the simulated long-term mean change (a fitted trend) from the projection, apply quantile mapping trained on the historical period, then restore the trend, so the model's mean change is preserved.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Cannon2015 (Cannon, A. J., Sobie, S. R., & Murdock, T. Q. (2015). Bias correction of GCM precipitation by quantile mapping: How well do methods preserve changes in quantiles and extremes? Journal of Climate, 28(17), 6938–6959.)
- Implementations: `python:xsdba.DetrendedQuantileMapping`
- Validation sources: package_tests: xsdba adjustment tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Linear scaling of monthly means (`bc.linear_scaling`)
Use when: Short records or a correction of the mean bias only; a transparent baseline.

Correct each simulated value by the difference (temperature) or ratio (precipitation) between observed and historical-simulated monthly means.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- References: Teutschbein2012 (Teutschbein, C., & Seibert, J. (2012). Bias correction of regional climate model simulations for hydrological climate-change impact studies: Review and evaluation of different methods. Journal of Hydrology, 456–457, 12–29.); Spuler2024 (Spuler, F. R., Wessel, J. B., Comyn-Platt, E., Varndell, J., & Cagnazzo, C. (2024). ibicus: A new open-source Python package and comprehensive interface for statistical bias adjustment and evaluation in climate modelling (v1.0.1). Geoscientific Model Development, 17(3), 1249–1269.)
- Implementations: `python:ibicus.debias.LinearScaling`, `python:xsdba.Scaling`
- Validation sources: cross_implementation: ibicus versus xsdba Scaling
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Delta change (perturbed observations) (`bc.delta_change`)
Use when: Scenario studies that keep the observed variability.

Compute the model's change between historical and future periods per month (difference or ratio of means) and apply it to the observed series, which then stands for the future climate.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- References: Teutschbein2012 (Teutschbein, C., & Seibert, J. (2012). Bias correction of regional climate model simulations for hydrological climate-change impact studies: Review and evaluation of different methods. Journal of Hydrology, 456–457, 12–29.); Spuler2024 (Spuler, F. R., Wessel, J. B., Comyn-Platt, E., Varndell, J., & Cagnazzo, C. (2024). ibicus: A new open-source Python package and comprehensive interface for statistical bias adjustment and evaluation in climate modelling (v1.0.1). Geoscientific Model Development, 17(3), 1249–1269.)
- Implementations: `python:ibicus.debias.DeltaChange`
- Validation sources: package_tests: ibicus tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### ISIMIP3BASD trend-preserving parametric quantile mapping (`bc.isimip3basd`)
Use when: Daily precipitation with dry days, and bounded variables.

Per day-of-year window, detrend, fit parametric distributions to observations and simulations, transfer the simulated change in each quantile onto the observed distribution, handle bounds and dry-day frequency explicitly, and restore the trend.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Lange2019 (Lange, S. (2019). Trend-preserving bias adjustment and statistical downscaling with ISIMIP3BASD (v1.0). Geoscientific Model Development, 12(7), 3055–3070.); Spuler2024 (Spuler, F. R., Wessel, J. B., Comyn-Platt, E., Varndell, J., & Cagnazzo, C. (2024). ibicus: A new open-source Python package and comprehensive interface for statistical bias adjustment and evaluation in climate modelling (v1.0.1). Geoscientific Model Development, 17(3), 1249–1269.)
- Implementations: `python:ibicus.debias.ISIMIP`
- Validation sources: package_tests: ibicus ISIMIP tests against the ISIMIP3BASD reference code
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Multivariate N-dimensional pdf transform (MBCn) (`bc.mbcn`)
Use when: Several variables whose joint behaviour matters (P and T for SPEI, ET0 inputs), since univariate adjustment breaks the relationships between variables.

Iteratively rotate the multivariate data by random orthogonal matrices and apply univariate quantile delta mapping along each rotated axis until the simulated joint distribution matches the observed one; finish with univariate QDM to restore marginals.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Cannon2018 (Cannon, A. J. (2018). Multivariate quantile mapping bias correction: An N-dimensional probability density function transform for climate model simulations of multiple variables. Climate Dynamics, 50(1–2), 31–49.)
- Implementations: `r:MBC::MBCn`, `python:xsdba.MBCn`
- Validation sources: cross_implementation: MBC::MBCn versus xsdba MBCn
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Bias correction and spatial disaggregation (BCSD) (`bc.bcsd`)
Use when: Spatial downscaling of a coarse model field to a finer grid.

Aggregate observations to the model grid; quantile-map the model per month at that scale; express the corrected fields as anomalies (differences or ratios) from the coarse climatology, interpolate them to the fine grid and apply them to the fine-scale observed climatology.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Wood2004 (Wood, A. W., Leung, L. R., Sridhar, V., & Lettenmaier, D. P. (2004). Hydrologic implications of dynamical and statistical approaches to downscaling climate model outputs. Climatic Change, 62(1–3), 189–216.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Localized constructed analogs (LOCA) (`bc.loca`)
Use when: Spatial downscaling of a coarse model field to a finer grid.

Bias-correct the coarse model field, find for each day the observed days whose coarse patterns best match it within a region around each fine cell, and build the fine-scale field from the single best local analog scaled to match the model's coarse value.
- Assumes Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Pierce2014 (Pierce, D. W., Cayan, D. R., & Thrasher, B. L. (2014). Statistical downscaling using localized constructed analogs (LOCA). Journal of Hydrometeorology, 15(6), 2558–2585.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Not in the graph yet
- Local intensity scaling (LOCI); the procedure proposed no method id.
- Leave-one-year-out cross-validation as a single step; the procedure proposed no method id.

## Assumptions and their checks
- Model bias is the same in the calibration period and the period it is applied to: checked by `eval.product.continuous`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Checks
- Observations and simulation share variable, units, time step, calendar, and grid or point; regrid first with `transform.regrid`.
- Set `kind: multiplicative` for precipitation and other non-negative amounts and `additive` for temperature.
- For a satellite or reanalysis product evaluated against gauges over one period, pass the same product as `file` and `hist`.
- With a training overlap shorter than 30 years, use `bc.linear_scaling` and report the training length.
- Use a split sample: train on part of the overlap (`train_start`, `train_end`), adjust the held-out years, and compare raw and adjusted errors with `eval.product.continuous` (`eval.error_stats`, `eval.kge`).
- For precipitation, also compare wet-day frequency on the held-out years with `eval.product.categorical`.

## Reporting
- Method id, package and version, `kind`, `group`, `nquantiles`, and the training and application periods.
- Held-out bias, RMSE and KGE before and after adjustment, per season or month when grouped.

## Pitfalls
- Adjusted output is only as good as the training overlap; if held-out errors do not drop, report that and do not use the adjusted series.
- Quantile mapping a grid cell to a station inflates variance and cannot add missing spatial detail (Maraun2016); state the scale gap.
- Values outside the training range are extrapolated; inspect the upper tail of adjusted precipitation.
