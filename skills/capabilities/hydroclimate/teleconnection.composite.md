---
name: teleconnection.composite
description: Composites of a hydrologic variable or field by climate-mode phase, with significance (Hydroclimatology and land–atmosphere).
---

# Composites of a hydrologic variable or field by climate-mode phase, with significance

`teleconnection.composite` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- In `phases`: `events<event,region>[climate_index]`
- Out `file`: `$k<static,$s>[$v]:anomaly`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `season` | string |  | Months to composite, e.g. DJF |
| `lag_months` | integer | `0` |  |
| `alpha` | number | `0.05` |  |

## Methods

### Phase composites with Welch's t-test (`composite.welch`)
Select the season (and lag) of each year by phase; composite anomaly is the mean of the warm (or cold) years minus the mean of neutral years; significance from Welch's unequal-variance t-test at each site or grid cell (field significance through stats.field_significance).
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Ropelewski1987 (Ropelewski, C. F., & Halpert, M. S. (1987). Global and regional scale precipitation patterns associated with the El Niño/Southern Oscillation. Monthly Weather Review, 115(8), 1606–1626.)
- Implementations: `python:scipy.stats.ttest_ind`, `r:stats::t.test`
- Validation sources: cross_implementation: scipy versus R stats::t.test
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Phase composites with a permutation (resampling) test (`composite.permutation`)
Compute the composite difference as in the t-test method; build its null distribution by repeatedly reassigning phase labels among years at random; the p-value is the fraction of permuted differences at least as large in magnitude.
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: Ropelewski1987 (Ropelewski, C. F., & Halpert, M. S. (1987). Global and regional scale precipitation patterns associated with the El Niño/Southern Oscillation. Monthly Weather Review, 115(8), 1606–1626.)
- Implementations: `python:scipy.stats.permutation_test`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index)
- Shared transforms that can prepare its input: `transform.peaks_over_threshold`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
