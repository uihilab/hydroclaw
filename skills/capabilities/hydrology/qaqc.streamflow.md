---
name: qaqc.streamflow
description: Streamflow QA/QC and gap filling (Land hydrology).
---

# Streamflow QA/QC and gap filling

`qaqc.streamflow` · Land hydrology · Streamflow QA, flow-duration curves, signatures and timing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- Out `file`: `series<daily,$s>[discharge]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_gap_days` | integer | `7` |  |
| `drop_provisional` | boolean | `false` |  |
| `outlier_sd` | number | `6` |  |

## Methods

### Negative-value, gap and outlier screening with interpolation of short gaps (`qaqc_streamflow.screen_interpolate`)
Set negative discharges and non-numeric codes to missing; flag day-to-day changes larger than outlier_sd standard deviations of the log-differenced series; interpolate gaps up to max_gap_days linearly and leave longer gaps missing, recording every change in a flag column.
- Implementations: `python:pandas.Series.interpolate`
- Runs: through `hydro-qaqc-streamflow` (no separate library entry)

Skills that run this capability: `hydro-qaqc-streamflow`.

## Checks
- Decide whether to keep values USGS flags as provisional, ice-affected or estimated (`drop_provisional`) and record the decision with `record_decision`.
- Outliers are flagged, not removed.

## Reporting
- Per gage: period of record and missing fraction.

## Pitfalls
- Interpolating long gaps fabricates recessions and biases low-flow statistics; leave gaps longer than `max_gap_days` missing.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `streamflow.fdc` (Flow-duration curve), `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `streamflow.timing` (Annual streamflow timing (centre of volume, spring pulse onset)), `baseflow.separation` (Baseflow separation and BFI), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `routing.channel` (Channel flood routing of an inflow hydrograph), `waterquality.cq.relationship` (Concentration-discharge relationship: power-law slope, variability ratio, breakpoints), `waterquality.loads` (Daily and annual constituent loads from samples and daily discharge), `waterquality.flow_normalized` (Annual flow-normalized concentration and flux (stationary or generalized flow normalization)), `waterquality.flow_normalized.uncertainty` (Confidence bands on annual flow-normalized concentration and flux), `waterquality.trend` (Change in flow-normalized concentration and flux between years or periods), `waterquality.flow_adjust` (Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests), `waterquality.loads.diagnostics` (Load-model diagnostics: flux bias statistic and residual summaries), `sediment.rating_curve` (Suspended-sediment rating curve and daily sediment concentration and load), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity)), `figure.waterquality` (Water-quality figures: WRTDS concentration surface contours, concentration versus discharge)
- Also accepted by 63 analyses that take any series.
