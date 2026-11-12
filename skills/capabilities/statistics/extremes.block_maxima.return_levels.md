---
name: extremes.block_maxima.return_levels
description: Return levels from block maxima (GEV or Gumbel) (Statistics).
---

# Return levels from block maxima (GEV or Gumbel)

`extremes.block_maxima.return_levels` · Statistics · Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]:block_max`
- Out `file`: `table<static,$s>[$v]:return_levels`
- Out `fit`: `model<static,$s>[$v]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `return_periods` | number[] | `[2,5,10,25,50,100]` |  |
| `distribution` | string (gev, gumbel) | `"gev"` |  |
| `ci_method` | string (profile, bootstrap, normal, none) | `"profile"` |  |
| `alpha` | number | `0.05` |  |
| `n_boot` | integer | `1000` |  |

## Methods

### GEV by maximum likelihood with profile-likelihood intervals (`gev.mle_profile`)
Use when: Asymmetric confidence intervals for the return levels are needed.

Fit the GEV location, scale and shape by maximizing the likelihood of the block maxima; return levels are GEV quantiles at non-exceedance probability 1 - 1/T. Confidence limits for each return level come from the profile likelihood, re-parameterizing the model in terms of that return level and inverting the chi-squared(1) likelihood-ratio test.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes At least 20 values: checked by `qaqc.completeness`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Jenkinson1955 (Jenkinson, A. F. (1955). The frequency distribution of the annual maximum (or minimum) values of meteorological elements. Quarterly Journal of the Royal Meteorological Society, 81(348), 158–171.); Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.); GillelandKatz2016 (Gilleland, E., & Katz, R. W. (2016). extRemes 2.0: An extreme value analysis package in R. Journal of Statistical Software, 72(8), 1–39.)
- Implementations: `r:extRemes::fevd`, `r:ismev::gev.prof`
- Validation sources: published: Coles (2001) Port Pirie annual maximum sea levels (ismev::portpirie): published GEV MLE estimates and profile-likelihood limits for the 10- and 100-year levels; cross_implementation: extRemes::ci.fevd(method='proflik') versus ismev::gev.prof
- Runs: library script `r/gev.mle_profile.R`, tested: USGS 01646500 annual peaks 1991-2020; Galveston annual skew-surge maxima 1990-2023 (100-yr 1.79 m, 95% 1.32-3.50 m)

### GEV by maximum likelihood with bootstrap intervals (`gev.mle_bootstrap`)
Fit the GEV by maximum likelihood; return levels are GEV quantiles at 1 - 1/T. Confidence limits are percentiles of the return levels refitted to n_boot resamples of the block maxima.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes At least 20 values: checked by `qaqc.completeness`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.); Efron1979 (Efron, B. (1979). Bootstrap methods: Another look at the jackknife. The Annals of Statistics, 7(1), 1–26.)
- Implementations: `python:pyextremes.EVA.fit_model`, `r:extRemes::ci.fevd`, `python:scipy.stats.genextreme.fit`
- Validation sources: cross_implementation: pyextremes versus extRemes on ismev::portpirie (point estimates; interval widths agree within Monte Carlo error)
- Runs: package call `extRemes::fevd`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020; GMLE and L-moment GEV agree within 3% at T=2-10; library script `python/gev.mle_bootstrap.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

### GEV fitted by L-moments (`gev.lmoments`)
Use when: Short or skewed records, non-US practice, or regional work.

Compute sample L-moments from unbiased probability-weighted moments; solve the GEV shape from L-skewness by Hosking's approximation, then the scale and location; return levels are GEV quantiles at 1 - 1/T, with bootstrap confidence limits.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Hosking1990 (); HoskingWallisWood1985 (Hosking, J. R. M., Wallis, J. R., & Wood, E. F. (1985). Estimation of the generalized extreme-value distribution by the method of probability-weighted moments. Technometrics, 27(3), 251–261.)
- Implementations: `python:lmoments3.distr.gev.lmom_fit`, `r:lmomco::pargev`, `r:lmom::pelgev`
- Validation sources: package_tests: lmomco examples for pargev and lmom examples for pelgev; cross_implementation: lmoments3 versus lmom::pelgev versus lmomco::pargev
- Runs: package call `lmomco::lmoms`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020; GMLE and L-moment GEV agree within 3% at T=2-10

### GEV by generalized maximum likelihood (Martins and Stedinger) (`gev.gmle`)
Use when: Short records in which the maximum-likelihood shape estimate is unstable.

Maximize the GEV likelihood multiplied by a geophysical prior on the shape parameter (a beta distribution restricting the shape to about (-0.5, 0.5), centred near -0.1 in Hosking's sign convention), which stabilizes the shape in short records; return levels are GEV quantiles at 1 - 1/T.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: MartinsStedinger2000 (Martins, E. S., & Stedinger, J. R. (2000). Generalized maximum-likelihood generalized extreme-value quantile estimators for hydrologic data. Water Resources Research, 36(3), 737–744.); GillelandKatz2016 (Gilleland, E., & Katz, R. W. (2016). extRemes 2.0: An extreme value analysis package in R. Journal of Statistical Software, 72(8), 1–39.)
- Implementations: `r:extRemes::fevd`
- Validation sources: cross_implementation: extRemes GMLE versus MLE and L-moments on long records, where the prior's influence vanishes
- Runs: package call `extRemes::fevd`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020; GMLE and L-moment GEV agree within 3% at T=2-10

### GEV by Bayesian MCMC estimation (`gev.bayesian`)
Sample the GEV posterior by Markov chain Monte Carlo under weakly informative priors; return levels and their credible intervals are posterior quantiles of the GEV quantile at 1 - 1/T after discarding burn-in.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.); GillelandKatz2016 (Gilleland, E., & Katz, R. W. (2016). extRemes 2.0: An extreme value analysis package in R. Journal of Statistical Software, 72(8), 1–39.)
- Implementations: `r:extRemes::fevd`
- Validation sources: cross_implementation: posterior medians versus MLE estimates on ismev::portpirie
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Gumbel by maximum likelihood (`gumbel.mle`)
Fit the two-parameter Gumbel (GEV with zero shape) by maximum likelihood; return levels are Gumbel quantiles at 1 - 1/T; a likelihood-ratio test against the GEV indicates whether the zero-shape restriction is supported.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:scipy.stats.gumbel_r.fit`, `r:extRemes::fevd`
- Validation sources: cross_implementation: scipy gumbel_r.fit versus extRemes::fevd(type='Gumbel')
- Runs: package call `extRemes::fevd`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020; GMLE and L-moment GEV agree within 3% at T=2-10

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 20 values: checked by `qaqc.completeness`

## Pitfalls
- GEV shape signs differ: scipy `genextreme` and Hosking use k = −ξ relative to Coles; convert before comparing with published values.
