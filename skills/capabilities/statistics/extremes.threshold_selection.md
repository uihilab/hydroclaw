---
name: extremes.threshold_selection
description: Threshold-selection diagnostics for peaks over threshold (Statistics).
---

# Threshold-selection diagnostics for peaks over threshold

`extremes.threshold_selection` · Statistics · Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`
- Out `figure`: `figure<static,$s>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `thresholds` | number[] |  | Candidate thresholds; default is a grid of quantiles |
| `quantile_range` | number[] | `[0.9,0.995]` |  |
| `run_length` | string | `"3D"` | Declustering separation applied before fitting |

## Methods

### Mean residual life (mean excess) plot (`threshold.mean_residual_life`)
For each candidate threshold compute the mean of the excesses and its confidence band; the lowest threshold above which the mean excess is approximately linear in the threshold is consistent with a generalized Pareto tail.
- References: DavisonSmith1990 (Davison, A. C., & Smith, R. L. (1990). Models for exceedances over high thresholds. Journal of the Royal Statistical Society: Series B (Methodological), 52(3), 393–425.); Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:pyextremes.plot_mean_residual_life`, `r:extRemes::mrlplot`, `r:ismev::mrl.plot`
- Validation sources: published: Coles (2001) mean residual life plot for ismev::rain (Fig. 4.1)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Parameter stability plots (`threshold.parameter_stability`)
Fit the generalized Pareto distribution over a range of thresholds; report the shape and the modified scale (scale minus shape times threshold) with confidence intervals; choose the lowest threshold above which both are constant within their uncertainty.
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:pyextremes.plot_parameter_stability`, `r:extRemes::threshrange.plot`, `r:ismev::gpd.fitrange`
- Validation sources: cross_implementation: extRemes::threshrange.plot versus ismev::gpd.fitrange on ismev::rain
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Cross-validatory threshold selection (Northrop, Attalides and Jonathan) (`threshold.cross_validation`)
For each candidate threshold fit a Bayesian generalized Pareto model with a binomial exceedance probability; score its leave-one-out predictive performance on validation data above a common highest threshold; select the threshold with the best predictive score and report averaged inferences.
- References: Northrop2017 (Northrop, P. J., Attalides, N., & Jonathan, P. (2017). Cross-validatory extreme value threshold selection and uncertainty with application to ocean storm severity. Journal of the Royal Statistical Society: Series C (Applied Statistics), 66(1), 93–120.)
- Implementations: `r:threshr::ithresh`
- Validation sources: package_tests: threshr vignette examples (gom significant wave heights)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
