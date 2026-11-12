---
name: waterquality.flow_normalized
description: Annual flow-normalized concentration and flux (stationary or generalized flow normalization) (Water quality).
---

# Annual flow-normalized concentration and flux (stationary or generalized flow normalization)

`waterquality.flow_normalized` · Water quality · Constituent loads, flow normalization and yields. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `series<annual,$s>[$v,constituent_load]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `window_side` | integer | `0` | 0 for stationary flow normalization; half-width in years (e.g. 7) for generalized flow normalization |
| `pa_start` | integer | `10` | First month of the period of analysis |
| `pa_long` | integer | `12` | Length of the period of analysis in months |

## Methods

### WRTDS stationary flow normalization (`wq.fn.stationary`)
Use when: Discharge itself has no trend.

For each day, average the WRTDS concentration and flux surfaces over all discharges observed on that calendar day across the whole record (equal weight), removing the effect of year-to-year discharge variation; aggregate to annual flow-normalized values.
- References: Hirsch2010 (); HirschDeCicco2015 ()
- Implementations: `r:EGRET::tableResults`
- Validation sources: published: EGRET user guide flow-normalized results for the Choptank example
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate (WQP USGS-01646580, 1096 samples 1991-2020) with USGS 01646500 daily flow

### WRTDS generalized flow normalization (non-stationary discharge) (`wq.fn.generalized`)
Use when: Discharge itself trends.

As stationary flow normalization, but for each year draw the discharge distribution only from a window of years centred on it (windowSide), so trends in discharge itself are carried into the flow-normalized series.
- References: Choquette2019 (Choquette, A. F., Hirsch, R. M., Murphy, J. C., Johnson, L. T., & Confesor, R. B. (2019). Tracking changes in nutrient delivery to western Lake Erie: Approaches to compensate for variability and trends in streamflow. Journal of Great Lakes Research, 45(1), 21-39.)
- Implementations: `r:EGRET::runSeries`
- Validation sources: package_tests: EGRET examples for runSeries
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate (WQP USGS-01646580, 1096 samples 1991-2020) with USGS 01646500 daily flow

## Assumptions and their checks
- Values strictly positive where logs or ratios are taken: checked by `qaqc.range`
- At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 63 analyses that take any series.
