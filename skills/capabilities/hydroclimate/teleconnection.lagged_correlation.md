---
name: teleconnection.lagged_correlation
description: Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields) (Hydroclimatology and land–atmosphere).
---

# Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields)

`teleconnection.lagged_correlation` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- In `index`: `series<*,region>[climate_index]:index`
- Out `file`: `$k<static,$s>[$v]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `lags` | integer[] | `[0,1,2,3,6]` |  |
| `season` | string |  |  |
| `alpha` | number | `0.05` |  |

## Methods

### Lagged Pearson correlation with effective sample size (`lagcorr.pearson_neff`)
Shift the index by each lag and correlate it with the variable over common seasons; test r with the effective sample size reduced for the lag-1 autocorrelation of both series (Bretherton et al.); pass p-values to stats.field_significance for fields.
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Bretherton1999 (Bretherton, C. S., Widmann, M., Dymnikov, V. P., Wallace, J. M., & Bladé, I. (1999). The effective number of spatial degrees of freedom of a time-varying field. Journal of Climate, 12(7), 1990–2009.)
- Implementations: `python:xskillscore.pearson_r_eff_p_value`, `python:xskillscore.pearson_r`, `r:stats::ccf`
- Validation sources: cross_implementation: xskillscore versus R stats::cor.test at each lag
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Lagged Spearman rank correlation (`lagcorr.spearman`)
Shift the index by each lag and compute Spearman's rank correlation with the variable over common seasons; p-values from the t approximation, with the effective sample size reduced for autocorrelation when it is significant.
- References: Bretherton1999 (Bretherton, C. S., Widmann, M., Dymnikov, V. P., Wallace, J. M., & Bladé, I. (1999). The effective number of spatial degrees of freedom of a time-varying field. Journal of Climate, 12(7), 1990–2009.)
- Implementations: `python:scipy.stats.spearmanr`, `python:xskillscore.spearman_r`, `r:stats::cor.test`
- Validation sources: cross_implementation: scipy versus R stats::cor.test(method='spearman')
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `cpc-teleconnection-indices`, dataset `ncei-pdo`, dataset `psl-amo`, `teleconnection.index.enso` (ENSO index from sea-surface temperature (ONI, Niño 3.4, relative ONI)), `teleconnection.index.pdo` (Pacific Decadal Oscillation index from North Pacific SST), `teleconnection.index.nao` (North Atlantic Oscillation index from sea-level pressure), `teleconnection.index.amo` (Atlantic Multidecadal Oscillation index from North Atlantic SST)
