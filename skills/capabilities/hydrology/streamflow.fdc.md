---
name: streamflow.fdc
description: Flow-duration curve (Land hydrology).
---

# Flow-duration curve

`streamflow.fdc` · Land hydrology · Streamflow QA, flow-duration curves, signatures and timing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- Out `file`: `table<static,$s>[discharge]:quantiles`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `exceedance` | number[] | `[0.01,0.05,0.1,0.2,0.5,0.8,0.9,0.95,0.99]` |  |
| `period` | string (period_of_record, median_annual) | `"period_of_record"` |  |

## Methods

### Period-of-record flow-duration curve (`fdc.period_of_record`)
Use when: Q5, Q50, Q95 and the FDC slope of the whole record.

Rank all daily flows of the record; assign exceedance probabilities by the Weibull plotting position i/(n+1); interpolate flows at the requested exceedance probabilities (Q95 etc.).
- References: VogelFennessey1994 (Vogel, R. M., & Fennessey, N. M. (1994). Flow-duration curves. I: New interpretation and confidence intervals. Journal of Water Resources Planning and Management, 120(4), 485–504.)
- Implementations: `r:hydroTSM::fdc`, `python:numpy.quantile`
- Validation sources: cross_implementation: hydroTSM::fdc versus numpy Weibull quantiles
- Runs: package call `numpy.quantile`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 daily flow 1991-2020

### Median annual flow-duration curve with confidence intervals (`fdc.median_annual`)
Build one flow-duration curve per water year; at each exceedance probability take the median across years (the typical-year FDC) and nonparametric percentile bands as confidence intervals.
- References: VogelFennessey1994 (Vogel, R. M., & Fennessey, N. M. (1994). Flow-duration curves. I: New interpretation and confidence intervals. Journal of Water Resources Planning and Management, 120(4), 485–504.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Q5, Q50, Q95 and the FDC slope; plot the FDC on a probability axis.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
