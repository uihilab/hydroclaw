---
name: streamflow.timing
description: Annual streamflow timing (centre of volume, spring pulse onset) (Land hydrology).
---

# Annual streamflow timing (centre of volume, spring pulse onset)

`streamflow.timing` · Land hydrology · Streamflow QA, flow-duration curves, signatures and timing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- Out `file`: `table<annual,$s>[discharge]:signatures`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `year_start_month` | integer | `10` |  |
| `percent_volume` | number[] | `[25,50,75]` |  |

## Methods

### Centre of timing (date of 50 % of water-year volume) (`timing.center_of_volume`)
Use when: Shifts in snowmelt timing.

Accumulate daily flow over each water year; report the day of water year at which 25, 50 and 75 % of the annual volume has passed; the 50 % date is the centre of timing.
- References: Stewart2005 (Stewart, I. T., Cayan, D. R., & Dettinger, M. D. (2005). Changes toward earlier streamflow timing across western North America. Journal of Climate, 18, 1136–1155.)
- Implementations: `r:fasstr::calc_annual_flow_timing`
- Validation sources: package_tests: fasstr examples
- Runs: package call `fasstr::calc_annual_flow_timing`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 daily flow 1991-2020

### Spring pulse onset (`timing.spring_pulse`)
Within each year's snowmelt season, find the day at which the cumulative departure of daily flow from the seasonal mean flow is most negative; the next day is the spring pulse onset.
- References: Cayan2001 (Cayan, D. R., Kammerdiener, S. A., Dettinger, M. D., Caprio, J. M., & Peterson, D. H. (2001). Changes in the onset of spring in the western United States. Bulletin of the American Meteorological Society, 82(3), 399–415.); Stewart2005 (Stewart, I. T., Cayan, D. R., & Dettinger, M. D. (2005). Changes toward earlier streamflow timing across western North America. Journal of Climate, 18, 1136–1155.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Centre of timing per water year.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 19 analyses that take any series.
