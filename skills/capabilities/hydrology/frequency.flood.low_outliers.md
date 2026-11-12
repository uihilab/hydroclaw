---
name: frequency.flood.low_outliers
description: Potentially influential low floods (low-outlier test) (Land hydrology).
---

# Potentially influential low floods (low-outlier test)

`frequency.flood.low_outliers` · Land hydrology · Flood frequency: at-site, low outliers, regional, regression, non-stationary. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<annual,$s>[discharge]:block_max`
- Out `file`: `series<annual,$s>[discharge]:flagged`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `alpha` | number | `0.1` |  |

## Methods

### Multiple Grubbs-Beck test (Bulletin 17C) (`ffa.mgbt`)
Sort log10 peaks; for each candidate k of the smallest values compute the generalized Grubbs-Beck statistic of the k-th smallest against the moments of the larger values and its p-value; the low-outlier threshold is set by the largest k significant at alpha (sweeping out and in as in Cohn et al.).
- References: Cohn2013 (Cohn, T. A., England, J. F., Berenbrock, C. E., Mason, R. R., Stedinger, J. R., & Lamontagne, J. R. (2013). A generalized Grubbs-Beck test statistic for detecting multiple potentially influential low outliers in flood series. Water Resources Research, 49(8), 5047–5058.); England2019 ()
- Implementations: `r:MGBT::MGBT`
- Validation sources: package_tests: MGBT package examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Single Grubbs-Beck low-outlier test (Bulletin 17B) (`ffa.grubbs_beck`)
Compute the 10 % one-sided Grubbs-Beck critical value K_N for the record length; flag peaks whose log10 is below mean - K_N times the standard deviation.
- References: GrubbsBeck1972 (); IACWD1982 ()
- Validation sources: published: K_N table in Bulletin 17B Appendix 4 (IACWD, 1982)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-peaks`
- Shared transforms that can prepare its input: `transform.block_maxima`
- Feeds: `frequency.flood.annual` (At-site flood frequency from annual peaks), `routing.channel` (Channel flood routing of an inflow hydrograph), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 63 analyses that take any series.
