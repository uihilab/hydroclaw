---
name: changepoint.single
description: Single change-point (homogeneity) test (Connectivity).
---

# Single change-point (homogeneity) test

`changepoint.single` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:changepoints`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `alpha` | number | `0.05` |  |

## Methods

### Pettitt test (`changepoint.pettitt`)
Use when: One shift in the median at an unknown date.

Compute the Mann–Whitney-type statistic U(t) for every split point; the change point maximizes |U|; approximate the p-value from Pettitt's formula.
- References: Pettitt1979 ()
- Implementations: `r:trend::pettitt.test`, `python:pyhomogeneity.pettitt_test`
- Validation sources: cross_implementation: R trend::pettitt.test versus pyhomogeneity
- Runs: package call `trend::pettitt.test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020

### Standard normal homogeneity test (`changepoint.snht`)
Use when: Homogeneity testing of station records, especially for a shift near the ends of the series.

Standardize the series; for each split compute the weighted sum of squared segment means; compare the maximum with simulated critical values.
- References: Alexandersson1986 (Alexandersson, H. (1986). A homogeneity test applied to precipitation data. Journal of Climatology, 6, 661–675.)
- Implementations: `r:trend::snh.test`, `python:pyhomogeneity.snht_test`
- Validation sources: cross_implementation: R trend::snh.test versus pyhomogeneity
- Runs: package call `trend::snh.test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020

### Buishand range test (`changepoint.buishand`)
Use when: Homogeneity testing of station records.

Compute rescaled cumulative deviations from the mean; the range of the partial sums tests for a shift in mean.
- References: Buishand1982 (Buishand, T. A. (1982). Some methods for testing the homogeneity of rainfall records. Journal of Hydrology, 58, 11–27.)
- Implementations: `r:trend::br.test`, `python:pyhomogeneity.buishand_range_test`
- Validation sources: cross_implementation: R trend::br.test versus pyhomogeneity
- Runs: package call `trend::br.test`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`

## Reporting
- Report the change-point date with its p-value.

## Pitfalls
- A significant Pettitt or SNHT break in a station or product record may be an artifact of a station move or an instrument or product-version change; check the metadata before calling it a climate signal.
