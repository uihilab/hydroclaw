---
name: frequency.flood.annual
description: At-site flood frequency from annual peaks (Land hydrology).
---

# At-site flood frequency from annual peaks

`frequency.flood.annual` · Land hydrology · Flood frequency: at-site, low outliers, regional, regression, non-stationary. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<annual,$s>[discharge]:block_max`
- In `outliers`: `series<annual,$s>[discharge]:flagged (optional)`
- Out `file`: `table<static,$s>[discharge]:return_levels`
- Out `fit`: `model<static,$s>[discharge]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (lp3_mom, b17c_ema, lmoments) | `"lp3_mom"` |  |
| `distribution` | string (lp3, gev, glo, gno, pe3) | `"lp3"` |  |
| `return_periods` | number[] | `[2,5,10,25,50,100,200,500]` |  |
| `confidence` | number | `0.9` |  |
| `regional_skew` | number |  |  |
| `regional_skew_mse` | number |  |  |
| `perception_thresholds` | object |  | Historical-period censoring thresholds for EMA |

## Methods

### Log-Pearson Type III by method of moments on log10 (Bulletin 17B) (`ffa.lp3_b17b`)
Use when: US gaged floods, weighting the station skew with a regional skew (`regional_skew`, `regional_skew_mse`).

Take log10 of the annual peaks; screen low and high outliers with the Grubbs-Beck test; compute mean, standard deviation and station skew, optionally weighted with a regional skew by mean-squared errors; quantiles are LP3 frequency factors at 1 - 1/T, with Bulletin 17B confidence limits.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- References: IACWD1982 (); GrubbsBeck1972 ()
- Implementations: `python:scipy.stats.pearson3`
- Validation sources: cross_implementation: hydro-flood-frequency versus an independent scipy LP3 on USGS 01646500 (identical to 0.1 cfs)
- Runs: through `hydro-flood-frequency`, `hydro-r-lmom-ffa` (no separate library entry)

### Bulletin 17C: LP3 by the Expected Moments Algorithm with MGB low-outlier censoring (`ffa.b17c_ema`)
Use when: Historical floods, perception thresholds or censored low floods.

Censor potentially influential low floods identified by the multiple Grubbs-Beck test; represent historical and censored information as flow intervals with perception thresholds; estimate the LP3 moments of log10 flows by the Expected Moments Algorithm, weighting station skew with a regional skew; confidence intervals follow the EMA variance approximation of Bulletin 17C.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- References: England2019 (); Cohn1997 (Cohn, T. A., Lane, W. L., & Baier, W. G. (1997). An algorithm for computing moments-based flood quantile estimates when historical flood information is available. Water Resources Research, 33(9), 2089–2096.); Cohn2013 (Cohn, T. A., England, J. F., Berenbrock, C. E., Mason, R. R., Stedinger, J. R., & Lamontagne, J. R. (2013). A generalized Grubbs-Beck test statistic for detecting multiple potentially influential low outliers in flood series. Water Resources Research, 49(8), 5047–5058.)
- Validation sources: published: Worked examples in Bulletin 17C (England et al., 2019); cross_implementation: USGS PeakFQ program output for the same peak file
- Runs: through `hydro-flood-frequency`, `hydro-r-lmom-ffa` (no separate library entry)

### GEV, GLO, GNO or PE3 fitted by L-moments (`ffa.lmoments`)
Use when: Short or skewed records, non-US practice, or regional work.

Compute sample L-moments from unbiased probability-weighted moments; solve the chosen distribution's parameters from the first three L-moments (Hosking); return levels are quantiles at 1 - 1/T; confidence limits by parametric simulation.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Hosking1990 (); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomco::lmom2par`, `python:lmoments3.distr.gev.lmom_fit`
- Validation sources: cross_implementation: hydro-r-lmom-ffa (lmomco) versus lmoments3 on USGS 01646500 (identical Q100)
- Runs: through `hydro-flood-frequency`, `hydro-r-lmom-ffa` (no separate library entry)

Skills that run this capability: `hydro-flood-frequency` (validated), `hydro-r-lmom-ffa` (validated).

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 10 values: checked by `qaqc.completeness`

## Checks
- The skills read the column `flow_cfs` by default; set `flow_col` and state the units, since quantiles come out in input units.
- Peaks are taken by water year (October–September); daily input is reduced to water-year maxima from years with at least 330 days.

## Reporting
- Table of return period, annual exceedance probability, quantile and confidence limits with their level.
- Fitted parameters (log10 mean, standard deviation and skew, or L-moments and GEV location, scale and shape), record length and period, flagged low outliers, the goodness-of-fit p-value, and the trend and change-point results that support stationarity.
- Call the distribution fit adequate (e.g. "the LP3 fit was adequate") only when the claim check `distribution_fit_pass` is true.

## Pitfalls
- `hydro-flood-frequency` reports Grubbs–Beck low outliers but does not censor them; with zero flows or many small peaks use the multiple Grubbs–Beck test (`ffa.mgbt`) and say so.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-peaks`, `frequency.flood.low_outliers` (Potentially influential low floods (low-outlier test))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.block_maxima`, `transform.domain_mean`, `transform.point_extract`, `qaqc.range`
- Feeds: `frequency.flood.regression` (Regional regression of flood quantiles on basin characteristics (ungaged estimation)), `frequency.flood.nonstationary` (Non-stationary flood frequency: magnification factors and design-life risk)
- Also accepted by 23 analyses that take any series.
