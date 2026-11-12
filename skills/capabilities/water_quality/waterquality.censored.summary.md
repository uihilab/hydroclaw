---
name: waterquality.censored.summary
description: Summary statistics and percentiles of data with nondetects (left-censored values) (Water quality).
---

# Summary statistics and percentiles of data with nondetects (left-censored values)

`waterquality.censored.summary` · Water quality · Censored-data statistics and load-model diagnostics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:quantiles`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `censor_col` | string | `"remark"` | Column marking censored values ('<') |
| `probs` | number[] | `[0.1,0.25,0.5,0.75,0.9]` |  |

## Methods

### Kaplan-Meier estimates for left-censored data (`wq.censored.kaplan_meier`)
Use when: Default for nondetect statistics.

Flip left-censored values to right-censored, compute the Kaplan-Meier survival function, flip back, and read the mean (area under the curve) and percentiles from the estimated distribution.
- References: KaplanMeier1958 (Kaplan, E. L., & Meier, P. (1958). Nonparametric estimation from incomplete observations. Journal of the American Statistical Association, 53(282), 457-481.); Helsel2012 (Helsel, D. R. (2012). Statistics for censored environmental data using Minitab and R (2nd ed.). Wiley.)
- Implementations: `r:NADA2::cfit`, `r:EnvStats::enparCensored`
- Validation sources: cross_implementation: NADA2::cfit versus EnvStats::enparCensored
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Regression on order statistics (ROS) (`wq.censored.ros`)
Use when: Small n.

Compute plotting positions for detected and censored values with multiple detection limits; regress log detected values on normal scores; impute censored values from the fitted line and compute statistics on the combined set.
- References: HelselCohn1988 (Helsel, D. R., & Cohn, T. A. (1988). Estimation of descriptive statistics for multiply censored water quality data. Water Resources Research, 24(12), 1997-2004.); Helsel2012 (Helsel, D. R. (2012). Statistics for censored environmental data using Minitab and R (2nd ed.). Wiley.)
- Implementations: `r:NADA2::cenros`
- Validation sources: package_tests: NADA2 examples for cenros
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Maximum-likelihood lognormal fit to censored data (`wq.censored.mle`)
Use when: A lognormal distribution fits.

Fit a lognormal distribution by maximum likelihood with censored values contributing their cumulative probability below the detection limit; report mean, standard deviation and percentiles of the fitted distribution.
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Helsel2012 (Helsel, D. R. (2012). Statistics for censored environmental data using Minitab and R (2nd ed.). Wiley.)
- Implementations: `r:EnvStats::elnormCensored`, `python:scipy.stats.CensoredData`
- Validation sources: cross_implementation: EnvStats::elnormCensored versus scipy.stats lognorm fit on CensoredData
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
