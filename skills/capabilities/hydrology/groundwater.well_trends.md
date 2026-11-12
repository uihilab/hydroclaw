---
name: groundwater.well_trends
description: Trends at many wells with field significance (Mann-Kendall, Sen slope, false discovery rate) (Land hydrology).
---

# Trends at many wells with field significance (Mann-Kendall, Sen slope, false discovery rate)

`groundwater.well_trends` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,stations>[groundwater_level]`
- In `sites`: `table<static,stations>[groundwater_level]:attributes (optional)`
- Out `file`: `table<static,stations>[groundwater_level]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `min_years` | integer | `10` |  |
| `alpha` | number | `0.05` |  |
| `year_start_month` | integer | `10` |  |

## Methods

### Mann-Kendall and Sen slope per well with Benjamini-Hochberg control (`trend.wells_mk_fdr`)
Aggregate each well to water-year means, keep wells with at least the minimum number of years, test each for a monotonic trend (Mann-Kendall) with a Sen slope, and control the false discovery rate across wells.
- References: Mann1945 (); Sen1968 (); BenjaminiHochberg1995 (Benjamini, Y., & Hochberg, Y. (1995). Controlling the false discovery rate: A practical and powerful approach to multiple testing. Journal of the Royal Statistical Society: Series B (Methodological), 57(1), 289–300.)
- Implementations: `python:scipy.stats.kendalltau`, `python:statsmodels.stats.multitest.multipletests`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Assumptions and their checks
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 10 values: checked by `qaqc.completeness`

## Reporting
- Wells tested, wells kept by `min_years`, slopes per decade, the false-discovery rate, and the number of significant wells.

## Where its data come from and go
- Fed by: dataset `usgs-groundwater-field-area`, dataset `usgs-groundwater-daily-area`, dataset `usgs-groundwater-sites`, dataset `ca-dwr-periodic-gwl-area`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 24 analyses that take any series.
