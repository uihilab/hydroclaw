---
name: frequency.regional.growth_curve
description: Regional growth curve and at-site quantiles by the index-flood method (Statistics).
---

# Regional growth curve and at-site quantiles by the index-flood method

`frequency.regional.growth_curve` · Statistics · Regional frequency analysis by the index-flood method (Hosking and Wallis). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,stations>[$v]`
- In `groups`: `table<static,stations>[]:mask (optional)`
- Out `file`: `table<static,stations>[$v]:return_levels`
- Out `curve`: `table<static,region>[$v]:regional`
- Out `fit`: `model<static,region>[$v]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `distribution` | string (glo, gev, gno, pe3, gpa, kap, wak) | `"gev"` |  |
| `return_periods` | number[] | `[2,5,10,25,50,100]` |  |
| `nsim` | integer | `1000` | Simulations for the accuracy (error bounds) of regional quantiles |

## Methods

### Region-of-influence pooling (`rfa.region_of_influence`)
For each target site, rank other sites by a weighted Euclidean distance in standardized attribute space; pool the nearest sites until the pooled record reaches the target length; fit the growth curve to the pooled group as in the index-flood method.
- Assumes Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Burn1990 (Burn, D. H. (1990). Evaluation of regional flood frequency analysis with a region of influence approach. Water Resources Research, 26(10), 2257–2265.); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Index-flood regional L-moment algorithm (`rfa.index_flood`)
Scale each site's data by its mean (index flood); compute the record-length-weighted regional L-moment ratios; fit the chosen distribution to them to obtain the dimensionless growth curve; at-site quantiles are the growth curve times the site mean; error bounds come from simulating regions with the observed record lengths and heterogeneity.
- Assumes Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomRFA::regfit`
- Validation sources: published: Hosking and Wallis (1997) regional growth curve and quantile accuracy for the Cascades region (lmomRFA::Cascades)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Observations are serially independent: checked by `stats.autocorrelation`
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
