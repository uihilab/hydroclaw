---
name: stats.two_sample
description: Two-sample tests of location, distribution and spread (Statistics).
---

# Two-sample tests of location, distribution and spread

`stats.two_sample` · Statistics · Hypothesis tests: two-sample, unit root, field significance, quantile regression. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- In `other`: `series<*,*>[$v] (optional)`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `split_date` | string |  | Compare before and after this date when no second sample is given |
| `test` | string (mann_whitney, ks, welch_t, levene) | `"mann_whitney"` |  |
| `alternative` | string (two-sided, less, greater) | `"two-sided"` |  |

## Methods

### Mann-Whitney U (Wilcoxon rank-sum) test (`twosample.mann_whitney`)
Rank the pooled samples; U counts the pairs in which a value of the first sample exceeds one of the second; the p-value is exact for small samples without ties, else from the tie-corrected normal approximation.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: MannWhitney1947 (Mann, H. B., & Whitney, D. R. (1947). On a test of whether one of two random variables is stochastically larger than the other. The Annals of Mathematical Statistics, 18(1), 50–60.)
- Implementations: `python:scipy.stats.mannwhitneyu`, `r:stats::wilcox.test`
- Validation sources: cross_implementation: scipy mannwhitneyu versus R wilcox.test (same exact/asymptotic choice)
- Runs: package call `scipy.stats.mannwhitneyu`, tested: 2026-11-08, generic caller through the runner: USGS annual peak daily flows 1991-2020, 01646500 vs 01668000 (30 yr each); package call `scipy.stats.mannwhitneyu`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks split at 2006-01-01

### Two-sample Kolmogorov-Smirnov test (`twosample.ks`)
D is the maximum absolute difference between the two empirical distribution functions; the p-value is exact for small samples, else asymptotic.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Smirnov1948 (Smirnov, N. (1948). Table for estimating the goodness of fit of empirical distributions. The Annals of Mathematical Statistics, 19(2), 279–281.)
- Implementations: `python:scipy.stats.ks_2samp`, `r:stats::ks.test`
- Validation sources: cross_implementation: scipy ks_2samp versus R ks.test
- Runs: package call `scipy.stats.ks_2samp`, tested: 2026-11-08, generic caller through the runner: USGS annual peak daily flows 1991-2020, 01646500 vs 01668000 (30 yr each); package call `scipy.stats.ks_2samp`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks split at 2006-01-01

### Welch's unequal-variance t-test (`twosample.welch_t`)
t is the difference in sample means over the square root of the sum of the two variances divided by their sample sizes; degrees of freedom by the Welch-Satterthwaite approximation.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Welch1947 (Welch, B. L. (1947). The generalization of 'Student's' problem when several different population variances are involved. Biometrika, 34(1/2), 28–35.)
- Implementations: `python:scipy.stats.ttest_ind`, `r:stats::t.test`
- Validation sources: cross_implementation: scipy ttest_ind(equal_var=False) versus R t.test (default Welch)
- Runs: package call `scipy.stats.ttest_ind`, tested: 2026-11-08, generic caller through the runner: USGS annual peak daily flows 1991-2020, 01646500 vs 01668000 (30 yr each); package call `scipy.stats.ttest_ind`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks split at 2006-01-01

### Levene test of equal variances (Brown-Forsythe median variant) (`twosample.levene`)
Compute absolute deviations of each value from its group median; an ANOVA F test on these deviations tests equality of spread, robust to non-normality.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: BrownForsythe1974 (Brown, M. B., & Forsythe, A. B. (1974). Robust tests for the equality of variances. Journal of the American Statistical Association, 69(346), 364–367.)
- Implementations: `python:scipy.stats.levene`, `r:car::leveneTest`
- Validation sources: cross_implementation: scipy levene(center='median') versus car::leveneTest (default center=median)
- Runs: package call `scipy.stats.levene`, tested: 2026-11-08, generic caller through the runner: USGS annual peak daily flows 1991-2020, 01646500 vs 01668000 (30 yr each); package call `scipy.stats.levene`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks split at 2006-01-01

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 10 values: checked by `qaqc.completeness`
