---
name: distribution.fit
description: Fit candidate distributions and select by information criterion (Statistics).
---

# Fit candidate distributions and select by information criterion

`distribution.fit` · Statistics · Distribution fitting, model selection and sample L-moments. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- Out `fit`: `model<static,$s>[$v]:distribution`
- Out `file`: `table<static,$s>[$v]:metrics`
- Out `quantiles`: `table<static,$s>[$v]:quantiles`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `candidates` | string[] | `["norm","lognorm","gamma","pearson3","genextreme","gumbel_r","weibull_min"]` |  |
| `criterion` | string (aic, bic) | `"aic"` |  |
| `probabilities` | number[] | `[0.01,0.1,0.5,0.9,0.99]` |  |

## Methods

### Maximum-likelihood fit of candidate distributions (`dist.mle`)
Fit each candidate distribution by maximum likelihood; report parameters, log-likelihood, AIC and BIC, and quantiles at the requested probabilities from the best-ranked candidate.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Akaike1974 (Akaike, H. (1974). A new look at the statistical model identification. IEEE Transactions on Automatic Control, 19(6), 716–723.); Schwarz1978 (Schwarz, G. (1978). Estimating the dimension of a model. The Annals of Statistics, 6(2), 461–464.)
- Implementations: `python:scipy.stats.fit`, `r:fitdistrplus::fitdist`
- Validation sources: cross_implementation: scipy.stats.fit versus fitdistrplus::fitdist(method='mle')
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Method-of-moments fit (`dist.moments`)
Equate the sample mean, variance (and skewness for three-parameter distributions) to the distribution's moments and solve for the parameters.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Implementations: `python:scipy.stats.rv_continuous.fit`, `r:fitdistrplus::fitdist`
- Validation sources: cross_implementation: scipy method='MM' versus fitdistrplus method='mme'
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### L-moment fit of candidate distributions (`dist.lmoments`)
Compute sample L-moments; obtain the parameters of each candidate (GEV, GLO, GNO, PE3, GPA, Gumbel, Wakeby, kappa) from Hosking's L-moment relations.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Hosking1990 ()
- Implementations: `r:lmomco::lmom2par`, `python:lmoments3.distr.pe3.lmom_fit`
- Validation sources: cross_implementation: lmomco::lmom2par versus lmoments3 for each shared distribution
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Model selection by AIC and BIC (`dist.select_ic`)
Fit all candidates by maximum likelihood on the same sample; rank them by AIC (or BIC); report Akaike weights and goodness-of-fit statistics for each, and select the minimum-criterion model.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Akaike1974 (Akaike, H. (1974). A new look at the statistical model identification. IEEE Transactions on Automatic Control, 19(6), 716–723.); Schwarz1978 (Schwarz, G. (1978). Estimating the dimension of a model. The Annals of Statistics, 6(2), 461–464.)
- Implementations: `r:fitdistrplus::gofstat`, `python:scipy.stats.fit`
- Validation sources: cross_implementation: fitdistrplus::gofstat AIC versus AIC computed from scipy.stats.fit
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### L-moment ratio diagram selection (`dist.lmoment_ratio_diagram`)
Plot sample L-skewness against L-kurtosis with the theoretical curves of the candidate three-parameter distributions; select the distribution whose curve lies closest to the sample point (or the regional weighted mean).
- References: Hosking1990 (); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomco::lmrdia`
- Validation sources: published: Hosking and Wallis (1997) L-moment ratio curves (Appendix polynomial approximations)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- At least 20 values: checked by `qaqc.completeness`
