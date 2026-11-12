---
name: extremes.pot.return_levels
description: Return levels from peaks over threshold (generalized Pareto with Poisson occurrence) (Statistics).
---

# Return levels from peaks over threshold (generalized Pareto with Poisson occurrence)

`extremes.pot.return_levels` · Statistics · Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `events<event,$s>[$v]:pot`
- In `record`: `series<*,$s>[$v] (optional)`
- Out `file`: `table<static,$s>[$v]:return_levels`
- Out `fit`: `model<static,$s>[$v]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number |  | Threshold used to select the exceedances |
| `years` | number |  | Record length in years; taken from the record port when given |
| `return_periods` | number[] | `[2,5,10,25,50,100]` |  |
| `ci_method` | string (profile, bootstrap, normal, none) | `"profile"` |  |
| `alpha` | number | `0.05` |  |

## Methods

### Generalized Pareto by maximum likelihood with Poisson exceedance rate (`gpd.mle`)
Fit the generalized Pareto scale and shape to the declustered excesses over the threshold by maximum likelihood; estimate the annual exceedance rate as the number of clusters per year of record; the T-year level is the GPD quantile at exceedance probability 1/(rate·T) above the threshold, with profile-likelihood or delta-method limits.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Excesses over the chosen threshold follow a generalized Pareto distribution (stable shape and modified scale above it): checked by `extremes.threshold_selection`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: DavisonSmith1990 (Davison, A. C., & Smith, R. L. (1990). Models for exceedances over high thresholds. Journal of the Royal Statistical Society: Series B (Methodological), 52(3), 393–425.); Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:pyextremes.EVA.fit_model`, `r:extRemes::fevd`, `r:ismev::gpd.fit`
- Validation sources: published: Coles (2001) daily rainfall exceedances (ismev::rain, threshold 30 mm): published GPD estimates and return levels; cross_implementation: pyextremes versus extRemes::fevd(type='GP')
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Generalized Pareto by L-moments (probability-weighted moments) (`gpd.lmoments`)
With the threshold as known location, estimate the GPD scale and shape from the first two sample L-moments of the excesses; return levels follow from the Poisson exceedance rate as for the likelihood fit.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Excesses over the chosen threshold follow a generalized Pareto distribution (stable shape and modified scale above it): checked by `extremes.threshold_selection`
- References: HoskingWallis1987 (Hosking, J. R. M., & Wallis, J. R. (1987). Parameter and quantile estimation for the generalized Pareto distribution. Technometrics, 29(3), 339–349.); Hosking1990 ()
- Implementations: `python:lmoments3.distr.gpa.lmom_fit`, `r:lmomco::pargpa`
- Validation sources: cross_implementation: lmoments3 versus lmomco::pargpa
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Point-process (Poisson-GEV) model of threshold exceedances (`pp.mle`)
Fit the non-homogeneous Poisson point process whose parameters are those of the annual-maximum GEV to all exceedances of the threshold, by maximum likelihood; return levels are GEV quantiles of the implied annual maximum.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Excesses over the chosen threshold follow a generalized Pareto distribution (stable shape and modified scale above it): checked by `extremes.threshold_selection`
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.); Katz2002 (Katz, R. W., Parlange, M. B., & Naveau, P. (2002). Statistics of extremes in hydrology. Advances in Water Resources, 25(8–12), 1287–1304.)
- Implementations: `r:extRemes::fevd`, `r:ismev::pp.fit`
- Validation sources: cross_implementation: extRemes PP versus ismev::pp.fit on ismev::rain
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- Excesses over the chosen threshold follow a generalized Pareto distribution (stable shape and modified scale above it): checked by `extremes.threshold_selection`
