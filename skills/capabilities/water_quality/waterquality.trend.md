---
name: waterquality.trend
description: Change in flow-normalized concentration and flux between years or periods (Water quality).
---

# Change in flow-normalized concentration and flux between years or periods

`waterquality.trend` · Water quality · Water-quality trends (WRTDS, flow-adjusted Kendall, censored data). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `table<static,$s>[$v,constituent_load]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `year1` | integer |  |  |
| `year2` | integer |  |  |
| `group1` | integer[] |  | First and last year of the first period (runGroups) |
| `group2` | integer[] |  | First and last year of the second period (runGroups) |
| `window_side` | integer | `7` |  |
| `n_boot` | integer | `100` |  |

## Methods

### WRTDS change between two years (runPairs) (`wq.trend.wrtds_pairs`)
Use when: Change between two years.

Estimate flow-normalized concentration and flux for the two years from WRTDS surfaces fitted with data around each year; report the total change and its split into the concentration-discharge trend component and the discharge-trend component.
- References: Hirsch2010 (); Choquette2019 (Choquette, A. F., Hirsch, R. M., Murphy, J. C., Johnson, L. T., & Confesor, R. B. (2019). Tracking changes in nutrient delivery to western Lake Erie: Approaches to compensate for variability and trends in streamflow. Journal of Great Lakes Research, 45(1), 21-39.)
- Implementations: `r:EGRET::runPairs`
- Validation sources: package_tests: EGRET runPairs examples
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate 1995 vs 2019: concentration change -0.36 mg/L (CQTC -0.39, QTC +0.03)

### WRTDS change between two groups of years (runGroups) (`wq.trend.wrtds_groups`)
Use when: Change between two groups of years.

Average flow-normalized concentration and flux over each group of years and report their difference, with the same split into C-Q and discharge components as runPairs.
- References: Hirsch2010 (); Choquette2019 (Choquette, A. F., Hirsch, R. M., Murphy, J. C., Johnson, L. T., & Confesor, R. B. (2019). Tracking changes in nutrient delivery to western Lake Erie: Approaches to compensate for variability and trends in streamflow. Journal of Great Lakes Research, 45(1), 21-39.)
- Implementations: `r:EGRET::runGroups`
- Validation sources: package_tests: EGRET runGroups examples
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate 1992-2000 vs 2011-2019

### WRTDS bootstrap trend test (EGRETci) (`wq.trend.wrtds_bootstrap`)
Use when: Intervals, p-values and trend likelihoods for a WRTDS change.

Block-bootstrap the samples, refit WRTDS and recompute the runPairs change for each replicate; report the two-sided p-value, the likelihood descriptors of an upward or downward trend and confidence intervals on the change.
- References: Hirsch2015ci (Hirsch, R. M., Archfield, S. A., & De Cicco, L. A. (2015). A bootstrap method for estimating uncertainty of water quality trends. Environmental Modelling & Software, 73, 148-166.)
- Implementations: `r:EGRETci::runPairsBoot`, `r:EGRETci::wBT`
- Validation sources: package_tests: EGRETci vignette examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`

## Reporting
- Flow-normalized change in percent and in mg L-1 or kg yr-1, its C-Q and discharge components, and bootstrap intervals or likelihood.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
