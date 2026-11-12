---
name: extremes.nonstationary
description: Non-stationary GEV with parameters linked to time or a covariate (Statistics).
---

# Non-stationary GEV with parameters linked to time or a covariate

`extremes.nonstationary` · Statistics · Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]:block_max`
- In `covariate`: `series<*,*>[$w] (optional)`
- Out `file`: `table<static,$s>[$v]:return_levels`
- Out `fit`: `model<static,$s>[$v]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `location_fun` | string | `"~covariate"` | R formula for the location parameter; time is the covariate when none is given |
| `scale_fun` | string | `"~1"` |  |
| `shape_fun` | string | `"~1"` |  |
| `covariate_values` | number[] |  | Covariate values at which effective return levels are reported |
| `return_periods` | number[] | `[2,10,50,100]` |  |

## Methods

### Non-stationary GEV by maximum likelihood with likelihood-ratio selection (`gev.nonstationary_mle`)
Fit GEV models whose location (and optionally log-scale) is a linear function of time or a covariate by maximum likelihood; compare each with the stationary model by a likelihood-ratio (deviance) test and by AIC; report effective return levels at the requested covariate values.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.); Katz2002 (Katz, R. W., Parlange, M. B., & Naveau, P. (2002). Statistics of extremes in hydrology. Advances in Water Resources, 25(8–12), 1287–1304.); GillelandKatz2016 (Gilleland, E., & Katz, R. W. (2016). extRemes 2.0: An extreme value analysis package in R. Journal of Statistical Software, 72(8), 1–39.)
- Implementations: `r:extRemes::fevd`, `r:ismev::gev.fit`
- Validation sources: published: Coles (2001) Fremantle annual maximum sea levels with linear trend and SOI in the location (ismev::fremantle): published deviances and estimates; published: Gilleland and Katz (2016) Port Jervis winter maximum temperatures with the AO index in the location (extRemes::PORTw)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Non-stationary GEV by Bayesian MCMC (NEVA-style) (`gev.nonstationary_bayesian`)
Sample the posterior of a GEV whose location is linear in time or a covariate by Markov chain Monte Carlo; report posterior medians and credible intervals of effective return levels at the requested covariate values.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Cheng2014 (Cheng, L., AghaKouchak, A., Gilleland, E., & Katz, R. W. (2014). Non-stationary extreme value analysis in a changing climate. Climatic Change, 127(2), 353–369.); GillelandKatz2016 (Gilleland, E., & Katz, R. W. (2016). extRemes 2.0: An extreme value analysis package in R. Journal of Statistical Software, 72(8), 1–39.)
- Implementations: `r:extRemes::fevd`
- Validation sources: cross_implementation: posterior medians versus gev.nonstationary_mle on extRemes::PORTw
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
