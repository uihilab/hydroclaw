---
name: frequency.regional.distribution_selection
description: Goodness of fit of candidate regional distributions (Z statistic) (Statistics).
---

# Goodness of fit of candidate regional distributions (Z statistic)

`frequency.regional.distribution_selection` · Statistics · Regional frequency analysis by the index-flood method (Hosking and Wallis). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,stations>[$v]`
- In `groups`: `table<static,stations>[]:mask (optional)`
- Out `file`: `table<static,region>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `nsim` | integer | `500` |  |
| `candidates` | string[] | `["glo","gev","gno","pe3","gpa"]` |  |

## Methods

### Hosking-Wallis goodness-of-fit measure Z (`rfa.zdist`)
Fit each candidate three-parameter distribution to the regional weighted-average L-moments; Z is the difference between the candidate's L-kurtosis and the regional average L-kurtosis, bias-corrected and standardized by simulation from a fitted kappa region; candidates with |Z| <= 1.64 are acceptable.
- Assumes Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: HoskingWallis1993 (Hosking, J. R. M., & Wallis, J. R. (1993). Some statistics useful in regional frequency analysis. Water Resources Research, 29(2), 271–281.); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomRFA::regtst`
- Validation sources: published: Hosking and Wallis (1997) Z statistics for the Cascades region (lmomRFA::Cascades)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Observations are serially independent: checked by `stats.autocorrelation`
