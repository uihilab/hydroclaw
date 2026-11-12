---
name: routing.channel
description: Channel flood routing of an inflow hydrograph (Land hydrology).
---

# Channel flood routing of an inflow hydrograph

`routing.channel` · Land hydrology · Rainfall-runoff models, routing and model skill. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[discharge]`
- In `observed`: `series<$t,*>[discharge] (optional)`
- Out `file`: `series<$t,$s>[discharge]:simulated`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `K_hours` | number |  |  |
| `X` | number | `0.2` |  |
| `subreaches` | integer | `1` |  |
| `reach_length_m` | number |  |  |
| `slope` | number |  |  |
| `calibrate` | boolean | `false` |  |

## Methods

### Muskingum routing (`route.muskingum`)
Route inflow through storage S = K[XI + (1 - X)O] with coefficients C0, C1, C2 from K, X and the time step (split into subreaches so that 2KX <= dt <= 2K(1 - X)); calibrate K and X on an observed outflow hydrograph when given.
- References: HECHMS_Muskingum (U.S. Army Corps of Engineers, Hydrologic Engineering Center. (n.d.). Muskingum model. In HEC-HMS technical reference manual.)
- Validation sources: cross_implementation: HEC-HMS Muskingum reach for the same inflow and parameters
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Muskingum-Cunge routing (`route.muskingum_cunge`)
Compute K and X at each step from the kinematic wave celerity, reach length, slope and unit-width discharge so that numerical diffusion matches physical diffusion; route with the Muskingum coefficients.
- References: Cunge1969 (Cunge, J. A. (1969). On the subject of a flood propagation computation method (Muskingum method). Journal of Hydraulic Research, 7(2), 205–230.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-peaks`, dataset `usgs-nwis-field-measurements`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `frequency.flood.low_outliers` (Potentially influential low floods (low-outlier test)), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `baseflow.separation` (Baseflow separation and BFI), `rating.curve.apply` (Discharge from stage through a rating curve), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 63 analyses that take any series.
