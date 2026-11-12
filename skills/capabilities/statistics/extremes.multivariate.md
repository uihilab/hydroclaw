---
name: extremes.multivariate
description: Joint extremes of two variables: tail dependence and joint exceedance probabilities (Statistics).
---

# Joint extremes of two variables: tail dependence and joint exceedance probabilities

`extremes.multivariate` · Statistics · Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v,$w]`
- Out `file`: `table<static,$s>[$v,$w]:dependence`
- Out `fit`: `model<static,$s>[$v,$w]:dependence`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `thresholds` | number[] | `[0.95,0.95]` | Marginal thresholds (as quantiles when below 1) |
| `joint_levels` | number[][] |  | Pairs of levels at which joint exceedance probabilities are reported |

## Methods

### Tail-dependence coefficients chi and chi-bar (`taildep.chi`)
Transform both margins to uniform by ranks; estimate chi(u) = P(V > u | U > u) and chi-bar(u) over high quantiles u with confidence bands; chi tending to a positive limit indicates asymptotic dependence and chi-bar tending to 1 otherwise; joint exceedance probabilities at high quantiles follow from chi.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Coles1999 (Coles, S., Heffernan, J., & Tawn, J. (1999). Dependence measures for extreme value analyses. Extremes, 2(4), 339–365.)
- Implementations: `r:evd::chiplot`, `r:extRemes::taildep`
- Validation sources: published: Coles (2001) wave height and surge example (ismev::wavesurge) chi and chi-bar plots
- Runs: library script `r/taildep.chi.R`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023; library script `r/taildep.chi_quantiles.R`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

### Bivariate extreme-value distribution (logistic model) for componentwise maxima (`bvevd.logistic`)
Fit GEV margins and the logistic dependence parameter jointly by maximum likelihood to paired block maxima; joint and conditional exceedance probabilities of level pairs follow from the fitted bivariate distribution function.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Tawn1988 (Tawn, J. A. (1988). Bivariate extreme value theory: Models and estimation. Biometrika, 75(3), 397–415.); Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `r:evd::fbvevd`
- Validation sources: package_tests: evd examples for fbvevd (sealevel data)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Conditional extremes model (Heffernan and Tawn) (`conditional.heffernan_tawn`)
Fit GPD tails to each margin and transform to Laplace (or Gumbel) scale; regress one variable on the other above a high dependence threshold with the semi-parametric conditional model; simulate from the fitted model to estimate joint exceedance probabilities.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Excesses over the chosen threshold follow a generalized Pareto distribution (stable shape and modified scale above it): checked by `extremes.threshold_selection`
- References: HeffernanTawn2004 (Heffernan, J. E., & Tawn, J. A. (2004). A conditional approach for multivariate extreme values (with discussion). Journal of the Royal Statistical Society: Series B (Statistical Methodology), 66(3), 497–546.)
- Implementations: `r:texmex::mex`
- Validation sources: package_tests: texmex examples on winter air-pollution data (Heffernan and Tawn 2004 application)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
