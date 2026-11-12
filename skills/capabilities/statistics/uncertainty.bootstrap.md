---
name: uncertainty.bootstrap
description: Bootstrap confidence intervals for a statistic (iid or block) (Statistics).
---

# Bootstrap confidence intervals for a statistic (iid or block)

`uncertainty.bootstrap` · Statistics · Bootstrap and Monte Carlo uncertainty. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:interval`
- Out `replicates`: `table<static,$s>[$v]:ensemble`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `statistic` | string | `"mean"` | mean, median, std, quantile:<p>, sen_slope, or a capability id whose scalar output is resampled |
| `scheme` | string (iid, moving_block, stationary) | `"iid"` |  |
| `block_length` | integer |  | Chosen automatically (Politis-White) when omitted |
| `n_boot` | integer | `2000` |  |
| `ci_method` | string (percentile, bca, basic) | `"percentile"` |  |
| `alpha` | number | `0.05` |  |
| `seed` | integer |  |  |

## Methods

### Nonparametric iid bootstrap (`bootstrap.iid`)
Resample the values with replacement n_boot times, recompute the statistic on each resample, and form percentile, basic or bias-corrected and accelerated (BCa) confidence intervals.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Efron1979 (Efron, B. (1979). Bootstrap methods: Another look at the jackknife. The Annals of Statistics, 7(1), 1–26.); DavisonHinkley1997 (Davison, A. C., & Hinkley, D. V. (1997). Bootstrap methods and their application. Cambridge University Press.)
- Implementations: `python:scipy.stats.bootstrap`, `r:boot::boot`
- Validation sources: cross_implementation: scipy.stats.bootstrap versus boot::boot.ci (BCa limits agree within Monte Carlo error)
- Runs: package call `scipy.stats.bootstrap`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks; CI matches HydroLang bootstrap within resampling noise

### Moving-block bootstrap for dependent series (`bootstrap.moving_block`)
Resample overlapping blocks of block_length consecutive values with replacement and concatenate them to the original length, preserving short-range dependence; block length from the Politis-White automatic rule when not given; percentile intervals of the statistic.
- References: Kunsch1989 (Künsch, H. R. (1989). The jackknife and the bootstrap for general stationary observations. The Annals of Statistics, 17(3), 1217–1241.); PolitisWhite2004 (Politis, D. N., & White, H. (2004). Automatic block-length selection for the dependent bootstrap. Econometric Reviews, 23(1), 53–70.)
- Implementations: `python:arch.bootstrap.MovingBlockBootstrap`, `r:boot::tsboot`
- Validation sources: cross_implementation: arch MovingBlockBootstrap versus boot::tsboot(sim='fixed')
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Stationary bootstrap (random block lengths) (`bootstrap.stationary`)
Resample blocks whose lengths are geometric with mean block_length and that wrap around the end of the series, so resamples remain stationary; percentile intervals of the statistic.
- References: PolitisRomano1994 (Politis, D. N., & Romano, J. P. (1994). The stationary bootstrap. Journal of the American Statistical Association, 89(428), 1303–1313.); PolitisWhite2004 (Politis, D. N., & White, H. (2004). Automatic block-length selection for the dependent bootstrap. Econometric Reviews, 23(1), 53–70.)
- Implementations: `python:arch.bootstrap.StationaryBootstrap`, `r:boot::tsboot`
- Validation sources: cross_implementation: arch StationaryBootstrap versus boot::tsboot(sim='geom')
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
