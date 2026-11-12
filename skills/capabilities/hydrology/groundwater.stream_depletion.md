---
name: groundwater.stream_depletion
description: Stream depletion by a pumping well (analytical solutions) (Land hydrology).
---

# Stream depletion by a pumping well (analytical solutions)

`groundwater.stream_depletion` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `aquifer`: `table<static,point>[groundwater_level]:parameters (optional)`
- Out `file`: `series<daily,point>[discharge]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `transmissivity` | number |  | m2/day |
| `storativity` | number |  |  |
| `distance` | number |  | m, well to stream |
| `pumping_rate` | number |  | m3/day |
| `days` | integer | `365` |  |
| `streambed_conductance` | number |  | m/day (Hunt 1999) |
| `method` | string (glover_balmer, hunt1999) | `"glover_balmer"` |  |

## Methods

### Glover-Balmer solution (fully penetrating stream, no streambed resistance) (`sd.glover_balmer`)
Use when: Depletion of a stream by a pumping well when the streambed does not resist flow.

Depletion fraction Qs/Qw = erfc( sqrt( S d^2 / (4 T t) ) ).
- References: GloverBalmer1954 (Glover, R. E., & Balmer, G. G. (1954). River depletion resulting from pumping a well near a river. Eos, Transactions American Geophysical Union, 35(3), 468–470.)
- Implementations: `python:scipy.special.erfc`, `r:streamDepletr::glover`
- Runs: package call `streamDepletr::glover`, tested: 2026-11-08, generic caller through the runner: parameters only (T=500 m2/d, S=0.1, d=200 m); function runs, no field data

### Hunt solution with streambed conductance (`sd.hunt1999`)
Use when: Depletion of a stream by a pumping well when the streambed resists flow.

Depletion fraction for a partially penetrating stream with a streambed of conductance lambda (Hunt 1999).
- References: Hunt1999 (Hunt, B. (1999). Unsteady stream depletion from ground water pumping. Groundwater, 37(1), 98–102.); Zipper2018 (Zipper, S. C., Dallemagne, T., Gleeson, T., Boerman, T. C., & Hartmann, A. (2018). Groundwater pumping impacts on real stream networks: Testing the performance of simple management tools. Water Resources Research, 54(8), 5471–5486.)
- Implementations: `python:scipy.special.erfc`, `r:streamDepletr::hunt`
- Runs: package call `streamDepletr::hunt`, tested: 2026-11-08, generic caller through the runner: parameters only (T=500 m2/d, S=0.1, d=200 m); function runs, no field data

Skills that run this capability: `hydro-groundwater-analysis`.

## Checks
- Aquifer parameters come from an aquifer test (`groundwater.aquifer_test`) or a cited source, not defaults.

## Reporting
- Method, parameters with their sources, and the depletion fraction at the stated days.

## Pitfalls
- Glover-Balmer ignores streambed resistance and so gives the largest depletion; state which solution was used.

## Where its data come from and go
- Fed by: `groundwater.aquifer_test` (Aquifer (pumping) test analysis: transmissivity and storativity from drawdown)
- Feeds: `qaqc.streamflow` (Streamflow QA/QC and gap filling), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `streamflow.fdc` (Flow-duration curve), `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `streamflow.timing` (Annual streamflow timing (centre of volume, spring pulse onset)), `baseflow.separation` (Baseflow separation and BFI), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `routing.channel` (Channel flood routing of an inflow hydrograph), `balance.catchment` (Catchment water balance), `waterquality.cq.relationship` (Concentration-discharge relationship: power-law slope, variability ratio, breakpoints), `waterquality.loads` (Daily and annual constituent loads from samples and daily discharge), `waterquality.flow_normalized` (Annual flow-normalized concentration and flux (stationary or generalized flow normalization)), `waterquality.flow_normalized.uncertainty` (Confidence bands on annual flow-normalized concentration and flux), `waterquality.trend` (Change in flow-normalized concentration and flux between years or periods), `waterquality.flow_adjust` (Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests), `waterquality.loads.diagnostics` (Load-model diagnostics: flux bias statistic and residual summaries), `sediment.rating_curve` (Suspended-sediment rating curve and daily sediment concentration and load), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity)), `figure.waterquality` (Water-quality figures: WRTDS concentration surface contours, concentration versus discharge)
- Also accepted by 63 analyses that take any series.
