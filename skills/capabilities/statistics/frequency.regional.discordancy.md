---
name: frequency.regional.discordancy
description: Discordancy measure of each site within a region (Statistics).
---

# Discordancy measure of each site within a region

`frequency.regional.discordancy` · Statistics · Regional frequency analysis by the index-flood method (Hosking and Wallis). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,stations>[$v]`
- In `groups`: `table<static,stations>[]:mask (optional)`
- Out `file`: `table<static,stations>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `critical_D` | number | `3` | Hosking and Wallis critical value for regions of 15 or more sites |

## Methods

### Hosking-Wallis discordancy measure D (`rfa.discordancy`)
Compute each site's L-CV, L-skewness and L-kurtosis; D_i is the Mahalanobis distance of a site's ratios from the regional mean using the among-site covariance; sites with D above the critical value (3 for 15 or more sites) are flagged.
- Assumes At least 10 values: checked by `qaqc.completeness`
- References: HoskingWallis1993 (Hosking, J. R. M., & Wallis, J. R. (1993). Some statistics useful in regional frequency analysis. Water Resources Research, 29(2), 271–281.); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomRFA::regtst`
- Validation sources: published: Hosking and Wallis (1997) discordancy values for the Cascades annual precipitation region (lmomRFA::Cascades)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`
