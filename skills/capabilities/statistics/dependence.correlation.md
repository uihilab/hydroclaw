---
name: dependence.correlation
description: Correlation of two series with significance adjusted for autocorrelation (Statistics).
---

# Correlation of two series with significance adjusted for autocorrelation

`dependence.correlation` · Statistics · Correlation, lagged and causal dependence, copulas. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `other`: `series<$t,*>[$w]`
- Out `file`: `table<static,$s>[$v,$w]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (pearson, spearman, kendall) | `"pearson"` |  |
| `effective_n` | boolean | `true` |  |

## Methods

### Pearson correlation with effective sample size (`corr.pearson_neff`)
Compute the Pearson correlation on common dates; reduce the sample size to an effective n from the lag-1 autocorrelations of both series, n_eff = n(1 - r1x·r1y)/(1 + r1x·r1y), and test r with a t statistic on n_eff - 2 degrees of freedom.
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Pearson1895 (Pearson, K. (1895). Note on regression and inheritance in the case of two parents. Proceedings of the Royal Society of London, 58, 240–242.); Bretherton1999 (Bretherton, C. S., Widmann, M., Dymnikov, V. P., Wallace, J. M., & Bladé, I. (1999). The effective number of spatial degrees of freedom of a time-varying field. Journal of Climate, 12(7), 1990–2009.)
- Implementations: `python:scipy.stats.pearsonr`, `r:stats::cor.test`
- Validation sources: cross_implementation: scipy pearsonr versus R cor.test (unadjusted p-values), then the same n_eff formula
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Spearman rank correlation (`corr.spearman`)
Rank both series on common dates and compute the Pearson correlation of the ranks; test with the t approximation, using the effective sample size when the series are autocorrelated.
- References: Spearman1904 (Spearman, C. (1904). The proof and measurement of association between two things. The American Journal of Psychology, 15(1), 72–101.); Bretherton1999 (Bretherton, C. S., Widmann, M., Dymnikov, V. P., Wallace, J. M., & Bladé, I. (1999). The effective number of spatial degrees of freedom of a time-varying field. Journal of Climate, 12(7), 1990–2009.)
- Implementations: `python:scipy.stats.spearmanr`, `r:stats::cor.test`
- Validation sources: cross_implementation: scipy spearmanr versus R cor.test(method='spearman')
- Runs: package call `scipy.stats.spearmanr`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs 01668000 monthly flow, paired by date

### Kendall rank correlation (tau-b) (`corr.kendall`)
Count concordant and discordant pairs on common dates; tau-b corrects for ties; the p-value uses the normal approximation of the statistic's variance (exact for small samples without ties).
- References: Kendall1938 (Kendall, M. G. (1938). A new measure of rank correlation. Biometrika, 30(1/2), 81–93.)
- Implementations: `python:scipy.stats.kendalltau`, `r:stats::cor.test`
- Validation sources: cross_implementation: scipy kendalltau versus R cor.test(method='kendall')
- Runs: package call `scipy.stats.kendalltau`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs 01668000 monthly flow, paired by date

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`
