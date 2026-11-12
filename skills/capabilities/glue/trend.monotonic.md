---
name: trend.monotonic
description: Monotonic trend test and slope (Connectivity).
---

# Monotonic trend test and slope

`trend.monotonic` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `alpha` | number | `0.05` |  |
| `value_col` | string |  |  |

## Methods

### Mann–Kendall test with Sen's slope (`trend.mann_kendall_sen`)
Use when: Annual series without serial correlation.

Compute the Mann–Kendall S statistic and its variance with tie correction; two-sided p-value from the normal approximation; slope is the median of all pairwise slopes.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Mann1945 (); Kendall1975 (); Sen1968 ()
- Implementations: `python:pymannkendall.original_test`, `r:trend::mk.test`
- Validation sources: cross_implementation: pymannkendall versus R trend::mk.test and trend::sens.slope (done for hydro-mann-kendall)
- Runs: package call `pymannkendall.original_test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020; S, z, p match HydroLang MK and pymannkendall

### Modified Mann–Kendall (variance correction for autocorrelation) (`trend.mk_hamed_rao`)
Use when: Lag autocorrelation is present; this is the variant `hydro-mann-kendall` reports by default.

Detrend with Sen's slope; compute the ranks' significant autocorrelations; inflate the variance of S by the effective-sample-size factor; test as in Mann–Kendall.
- References: HamedRao1998 ()
- Implementations: `python:pymannkendall.hamed_rao_modification_test`, `r:modifiedmk::mmkh`
- Validation sources: cross_implementation: pymannkendall versus R modifiedmk::mmkh
- Runs: package call `pymannkendall.hamed_rao_modification_test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020; S, z, p match HydroLang MK and pymannkendall

### Trend-free pre-whitened Mann–Kendall (`trend.mk_prewhitened`)
Use when: Lag-1 autocorrelation dominates the serial dependence.

Remove Sen's slope, estimate lag-1 autocorrelation, pre-whiten the detrended series, add the trend back, then apply Mann–Kendall.
- References: Yue2002 (Yue, S., Pilon, P., Phinney, B., & Cavadias, G. (2002). The influence of autocorrelation on the ability to detect trend in hydrological series. Hydrological Processes, 16, 1807–1829.)
- Implementations: `python:pymannkendall.trend_free_pre_whitening_modification_test`, `r:modifiedmk::tfpwmk`
- Validation sources: cross_implementation: pymannkendall versus R modifiedmk::tfpwmk
- Runs: package call `pymannkendall.trend_free_pre_whitening_modification_test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020; S, z, p match HydroLang MK and pymannkendall

### Seasonal Kendall test (`trend.seasonal_kendall`)
Use when: Monthly or seasonal data, testing the trend within each season.

Apply Mann–Kendall within each season (month) and sum the statistics and variances across seasons; slope is the median of within-season pairwise slopes.
- References: HirschSlack1984 (Hirsch, R. M., & Slack, J. R. (1984). A nonparametric trend test for seasonal data with serial dependence. Water Resources Research, 20(6), 727–732.)
- Implementations: `python:pymannkendall.seasonal_test`, `r:trend::smk.test`
- Validation sources: cross_implementation: pymannkendall versus R trend::smk.test
- Runs: through `hydro-mann-kendall` (no separate library entry)

### Akritas-Theil-Sen trend for censored data (`wq.trend.ats_censored`)
Use when: Nondetects with one or more detection limits.

Compute Kendall's tau between censored concentrations and time treating nondetects as intervals; the slope is the Akritas-Theil-Sen estimator that makes Kendall's tau of the residuals zero; the intercept is from the Turnbull median of residuals.
- References: Akritas1995 (Akritas, M. G., Murphy, S. A., & LaValley, M. P. (1995). The Theil-Sen estimator with doubly censored data and applications to astronomy. Journal of the American Statistical Association, 90(429), 170-177.); Helsel2012 (Helsel, D. R. (2012). Statistics for censored environmental data using Minitab and R (2nd ed.). Wiley.)
- Implementations: `r:NADA2::ATS`
- Validation sources: package_tests: NADA2 examples for ATS
- Runs: through `hydro-mann-kendall` (no separate library entry)

### Seasonal Kendall test and ATS slope for censored data (`wq.trend.seasonal_kendall_censored`)
Use when: Seasonal data with nondetects at one or more detection limits.

Apply the censored Kendall test within each season and combine statistics across seasons as in the seasonal Kendall test; the overall slope is the Akritas-Theil-Sen estimator computed across seasons.
- References: HirschSlack1984 (Hirsch, R. M., & Slack, J. R. (1984). A nonparametric trend test for seasonal data with serial dependence. Water Resources Research, 20(6), 727–732.); Helsel2012 (Helsel, D. R. (2012). Statistics for censored environmental data using Minitab and R (2nd ed.). Wiley.)
- Implementations: `r:NADA2::censeaken`
- Validation sources: package_tests: NADA2 examples for censeaken
- Runs: through `hydro-mann-kendall` (no separate library entry)

Skills that run this capability: `hydro-mann-kendall` (validated).

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`

## Checks
- Test annual or coarser values: `hydro-mann-kendall` flags sub-annual series and refuses very long ones, so aggregate first with `transform.resample` (`target_freq: annual`).
- Test lag autocorrelation with `stats.autocorrelation` (Ljung–Box) before choosing the test variant.
- Trend detection power is low below about 20–30 years of record.

## Reporting
- Per series: n, period, the Mann–Kendall statistic (S, Z or tau), the p-value of the variant used, and the Sen slope in units per decade.
- Name the variant (original, Hamed–Rao, pre-whitened, seasonal) and α; do not call a trend significant without the p-value, α and variant.
- `hydro-mann-kendall` gives no interval for the Sen slope; `trend::sens.slope` through `run_method` returns one.

## Pitfalls
- Positive autocorrelation inflates the significance of the original Mann–Kendall test.
- A trend over a period that contains a step change is not monotonic; report the trend and change-point results together and do not fit a single slope across the break.
- Daily or monthly values carry seasonality; test annual aggregates or use the seasonal Kendall test.
- Short windows and the choice of window drive results; state the period and, where possible, test sensitivity to the start and end years.
- Gridded products can carry breaks from input changes (e.g. AORC wind speed, see the `aorc` dataset notes); mask or flag affected periods before testing.
