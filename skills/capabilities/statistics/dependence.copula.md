---
name: dependence.copula
description: Copula fit and selection with joint (AND/OR) return periods (Statistics).
---

# Copula fit and selection with joint (AND/OR) return periods

`dependence.copula` · Statistics · Correlation, lagged and causal dependence, copulas. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v,$w]`
- Out `file`: `table<static,$s>[$v,$w]:return_levels`
- Out `fit`: `model<static,$s>[$v,$w]:dependence`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `families` | string[] | `["gaussian","t","clayton","gumbel","frank","joe"]` |  |
| `criterion` | string (aic, bic) | `"aic"` |  |
| `return_periods` | number[] | `[10,50,100]` |  |
| `mu` | number | `1` | Mean interarrival time of events in years |

## Methods

### Bivariate parametric copula fit and selection by AIC (`copula.parametric_ic`)
Transform both margins to pseudo-observations by ranks (or fitted marginal distributions); fit each candidate one-parameter or two-parameter copula family by maximum (pseudo-)likelihood; select by AIC or BIC and check fit with the Cramer-von Mises goodness-of-fit test on the empirical copula.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: GenestFavre2007 (Genest, C., & Favre, A.-C. (2007). Everything you always wanted to know about copula modeling but were afraid to ask. Journal of Hydrologic Engineering, 12(4), 347–368.); Nelsen2006 (Nelsen, R. B. (2006). An introduction to copulas (2nd ed.). Springer.)
- Implementations: `r:VineCopula::BiCopSelect`, `r:copula::fitCopula`, `python:pyvinecopulib.Bicop.from_data`
- Validation sources: cross_implementation: VineCopula::BiCopSelect versus pyvinecopulib Bicop selection (same family set and criterion)
- Runs: library script `r/copula.parametric_ic.R`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

### Regular vine copula (more than two variables) (`copula.vine`)
Build a regular vine by Dissmann's algorithm: select tree structures by maximum spanning trees of absolute Kendall's tau, and for each edge select and fit a bivariate pair-copula family by AIC, proceeding tree by tree on conditional pseudo-observations.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Aas2009 (Aas, K., Czado, C., Frigessi, A., & Bakken, H. (2009). Pair-copula constructions of multiple dependence. Insurance: Mathematics and Economics, 44(2), 182–198.); Dissmann2013 (Dißmann, J., Brechmann, E. C., Czado, C., & Kurowicka, D. (2013). Selecting and estimating regular vine copulae and application to financial returns. Computational Statistics & Data Analysis, 59, 52–69.)
- Implementations: `r:VineCopula::RVineStructureSelect`, `python:pyvinecopulib.Vinecop.from_data`
- Validation sources: cross_implementation: VineCopula::RVineStructureSelect versus pyvinecopulib Vinecop on the same pseudo-observations
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Joint AND/OR return periods from a fitted copula (`copula.joint_return_period`)
With marginal non-exceedance probabilities u and v of a level pair and the fitted copula C, the OR return period is mu/(1 - C(u, v)) and the AND return period is mu/(1 - u - v + C(u, v)), where mu is the mean interarrival time of the events.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: SalvadoriDeMichele2004 (Salvadori, G., & De Michele, C. (2004). Frequency analysis via copulas: Theoretical aspects and applications to hydrological events. Water Resources Research, 40(12), W12511.); GenestFavre2007 (Genest, C., & Favre, A.-C. (2007). Everything you always wanted to know about copula modeling but were afraid to ask. Journal of Hydrologic Engineering, 12(4), 347–368.)
- Implementations: `r:copula::pCopula`, `r:VineCopula::BiCopCDF`
- Validation sources: check_values: Closed-form checks: independence copula gives AND = mu/((1-u)(1-v)); comonotone copula gives OR = AND = mu/(1 - min(u, v))
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- At least 20 values: checked by `qaqc.completeness`
