---
name: waterquality.loads
description: Daily and annual constituent loads from samples and daily discharge (Water quality).
---

# Daily and annual constituent loads from samples and daily discharge

`waterquality.loads` · Water quality · Constituent loads, flow normalization and yields. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `series<daily,$s>[constituent_load]:loads`
- Out `annual`: `table<annual,$s>[constituent_load]:loads`
- Out `concentration`: `series<daily,$s>[$v]:prediction`
- Out `model`: `model<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `window_y` | number | `7` | WRTDS half-window in years |
| `window_q` | number | `2` | WRTDS half-window in ln(discharge) |
| `window_s` | number | `0.5` | WRTDS half-window in season (fraction of year) |
| `year_start_month` | integer | `10` | 10 for U.S. water years |
| `model_number` | integer |  | LOADEST predefined model 1-9; omit for automatic selection by AIC |

## Methods

### Weighted Regressions on Time, Discharge, and Season (WRTDS) (`wq.load.wrtds`)
Use when: Default for loads and trends; about 100+ samples over decades.

For each point of a grid over time and ln(discharge), fit a weighted censored regression of ln(concentration) on time, ln(discharge) and annual sine and cosine terms, with tricube weights in time, discharge and season (half-windows 7 years, 2 ln units, 0.5 year, widened until enough samples are in range); interpolate the surface to each day, retransform with the regression's standard error, and multiply by discharge for daily flux; sum to water years.
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- Assumes At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`
- References: Hirsch2010 (); HirschDeCicco2015 ()
- Implementations: `r:EGRET::modelEstimation`
- Validation sources: published: EGRET user guide worked example (Choptank River nitrate, Choptank_eList) in Hirsch and De Cicco (2015)
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate (WQP USGS-01646580, 1096 samples 1991-2020) with USGS 01646500 daily flow

### WRTDS-Kalman (WRTDS with AR(1) residual interpolation) (`wq.load.wrtds_kalman`)
Use when: Best daily and annual loads for specific years (not trends).

Fit WRTDS; compute standardized residuals on sampled days; between samples, generate residuals from a first-order autoregressive process (rho about 0.9) conditioned on the bracketing observed residuals, by repeated simulation; add to the WRTDS estimate and average the realizations for daily concentration and flux.
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- Assumes At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`
- References: ZhangHirsch2019 (Zhang, Q., & Hirsch, R. M. (2019). River water-quality concentration and flux estimation can be improved by accounting for serial correlation through an autoregressive model. Water Resources Research, 55(11), 9705-9723.); Hirsch2010 ()
- Implementations: `r:EGRET::WRTDSKalman`
- Validation sources: package_tests: EGRET WRTDSKalman vignette on the Choptank example data
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate (WQP USGS-01646580, 1096 samples 1991-2020) with USGS 01646500 daily flow

### LOADEST rating-curve regression (AMLE) (`wq.load.loadest_amle`)
Use when: Shorter records; comparison with published LOADEST loads.

Regress ln(load) on centred ln(discharge), its square, decimal time and its square, and annual sine and cosine terms (one of nine predefined models, chosen by AIC); estimate coefficients by adjusted maximum-likelihood for censored data; predict daily loads with bias-corrected retransformation and sum by period.
- Assumes Residuals approximately normal: checked by `stats.normality`
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- References: Runkel2004 (Runkel, R. L., Crawford, C. G., & Cohn, T. A. (2004). Load Estimator (LOADEST): A FORTRAN program for estimating constituent loads in streams and rivers. U.S. Geological Survey Techniques and Methods, book 4, chap. A5.); Cohn1989 (Cohn, T. A., DeLong, L. L., Gilroy, E. J., Hirsch, R. M., & Wells, D. K. (1989). Estimating constituent loads. Water Resources Research, 25(5), 937-942.)
- Implementations: `r:rloadest::loadReg`
- Validation sources: published: rloadest vignettes reproducing the LOADEST user-guide applications (Runkel et al. 2004); rloadest installs from the USGS-R GitHub repository, not CRAN
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Beale ratio estimator (stratified, bias-corrected) (`wq.load.beale_ratio`)
Within each stratum (year or flow class), multiply the mean daily discharge of the full record by the ratio of mean sampled load to mean sampled discharge, with Beale's bias correction from the sample covariance of load and discharge.
- References: Dolan1981 (Dolan, D. M., Yui, A. K., & Geist, R. D. (1981). Evaluation of river load estimation methods for total phosphorus. Journal of Great Lakes Research, 7(3), 207-214.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Composite method (regression plus interpolated residuals) (`wq.load.composite`)
Fit a rating-curve regression; interpolate its residuals linearly between sample times and add them to the regression estimate before computing loads.
- References: AulenbachHooper2006 (Aulenbach, B. T., & Hooper, R. P. (2006). The composite method: an improved method for stream-water solute load estimation. Hydrological Processes, 20(14), 3029-3047.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`

## Checks
- Run `waterquality.loads.diagnostics` after every WRTDS fit.

## Reporting
- Loads per water year (daily loads in kg d-1) with the flux bias statistic.

## Pitfalls
- Annual loads from WRTDS track discharge; report trends on flow-normalized values, not on annual loads.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `waterquality.yield` (Constituent yields: annual loads per unit drainage area)
- Also accepted by 66 analyses that take any series.
