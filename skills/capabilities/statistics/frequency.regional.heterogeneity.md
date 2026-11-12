---
name: frequency.regional.heterogeneity
description: Regional heterogeneity test (Statistics).
---

# Regional heterogeneity test

`frequency.regional.heterogeneity` · Statistics · Regional frequency analysis by the index-flood method (Hosking and Wallis). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,stations>[$v]`
- In `groups`: `table<static,stations>[]:mask (optional)`
- Out `file`: `table<static,region>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `nsim` | integer | `500` |  |
| `seed` | integer |  |  |

## Methods

### Hosking-Wallis heterogeneity measures H1, H2, H3 (`rfa.heterogeneity_h`)
Compute the record-length-weighted dispersion of at-site L-CV (H1), L-CV and L-skewness (H2) and L-skewness and L-kurtosis (H3); simulate nsim homogeneous regions from a fitted four-parameter kappa distribution with the same record lengths; H is the standardized difference between observed and simulated dispersion (H < 1 acceptably homogeneous, 1-2 possibly heterogeneous, > 2 definitely heterogeneous).
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: HoskingWallis1993 (Hosking, J. R. M., & Wallis, J. R. (1993). Some statistics useful in regional frequency analysis. Water Resources Research, 29(2), 271–281.); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.)
- Implementations: `r:lmomRFA::regtst`
- Validation sources: published: Hosking and Wallis (1997) heterogeneity measures for the Cascades region (lmomRFA::Cascades)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### k-sample Anderson-Darling homogeneity test (`rfa.heterogeneity_ad`)
Scale each site's sample by its mean (index value); apply the k-sample Anderson-Darling rank test that all sites share one distribution; reject homogeneity when the p-value is below alpha (preferred to H for highly skewed regions).
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: ScholzStephens1987 (Scholz, F. W., & Stephens, M. A. (1987). K-sample Anderson–Darling tests. Journal of the American Statistical Association, 82(399), 918–924.); Viglione2007 (Viglione, A., Laio, F., & Claps, P. (2007). A comparison of homogeneity tests for regional frequency analysis. Water Resources Research, 43(3), W03428.)
- Implementations: `python:scipy.stats.anderson_ksamp`
- Validation sources: check_values: Scholz and Stephens (1987) worked example values reproduced in the scipy anderson_ksamp tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 10 values: checked by `qaqc.completeness`
