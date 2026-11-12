---
name: lowflow.statistics
description: Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5) (Land hydrology).
---

# Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)

`lowflow.statistics` · Land hydrology · Low-flow frequency statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- Out `file`: `table<static,$s>[discharge]:return_levels`
- Out `series`: `series<annual,$s>[discharge]:block_min`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n_day` | integer | `7` |  |
| `return_periods` | number[] | `[2,5,10,20]` |  |
| `year_start_month` | integer | `4` |  |
| `distribution` | string (lp3, weibull, gev, lognormal) | `"lp3"` |  |

## Methods

### n-day low-flow frequency by log-Pearson Type III (USGS convention, e.g. 7Q10) (`lowflow.lp3_nday`)
Compute the n-day moving mean; take its minimum in each climatic year (April-March) with complete data; fit LP3 to log10 of the annual minima by moments (zero flows by conditional probability adjustment); the nQT is the quantile at non-exceedance probability 1/T.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Riggs1972 (Riggs, H. C. (1972). Low-flow investigations. U.S. Geological Survey Techniques of Water-Resources Investigations, book 4, chap. B1.)
- Implementations: `r:fasstr::compute_frequency_quantile`
- Validation sources: package_tests: fasstr frequency-analysis examples
- Runs: package call `fasstr::compute_frequency_quantile`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 daily flow 1991-2020; 7Q10 = 560.8 cfs, same as fasstr called directly

### n-day low-flow frequency by L-moments (Weibull or GEV, WMO manual) (`lowflow.lmom_weibull`)
Build annual minima of the n-day mean (MAM-n); fit a three-parameter Weibull (or GEV) by L-moments; return the T-year low flow at non-exceedance probability 1/T.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: WMO2008 (Gustard, A., & Demuth, S. (Eds.). (2008). Manual on low-flow estimation and prediction (WMO-No. 1029, Operational Hydrology Report No. 50). World Meteorological Organization.); Hosking1990 ()
- Implementations: `r:lfstat::tyears`
- Validation sources: package_tests: lfstat examples reproducing the WMO low-flow manual
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- At least 10 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `frequency.flood.regression` (Regional regression of flood quantiles on basin characteristics (ungaged estimation)), `routing.channel` (Channel flood routing of an inflow hydrograph), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 65 analyses that take any series.
