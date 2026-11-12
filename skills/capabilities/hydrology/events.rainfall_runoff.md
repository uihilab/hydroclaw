---
name: events.rainfall_runoff
description: Rainfall-runoff event separation and event runoff coefficients (Land hydrology).
---

# Rainfall-runoff event separation and event runoff coefficients

`events.rainfall_runoff` · Land hydrology · Baseflow separation, recession analysis and event separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- In `precipitation`: `series<daily,*>[precipitation]`
- In `site`: `table<static,$s>[drainage_area]:attributes (optional)`
- Out `file`: `events<event,$s>[discharge,precipitation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bf_alpha` | number | `0.925` |  |
| `min_quickflow` | number |  |  |
| `pairing_window_days` | integer | `3` |  |

## Methods

### Event separation on quickflow with paired rainfall (hydroEvents) (`ev.hydroevents_baseflow`)
Separate baseflow with the Lyne-Hollick filter; define flow events where quickflow exceeds min_quickflow; identify rainfall events and pair each flow event with rainfall within the pairing window; the event runoff coefficient is event quickflow depth divided by event rainfall.
- References: WaskoGuo2022 (Wasko, C., & Guo, D. (2022). Understanding event runoff coefficient variability across Australia using the hydroEvents R package. Hydrological Processes, 36(4), e14563.); LyneHollick1979 ()
- Implementations: `r:hydroEvents::eventBaseflow`
- Validation sources: package_tests: hydroEvents package examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-site`, dataset `camels-us-streamflow`, dataset `camels-us-forcing-daymet`, dataset `nldi-nhdplus-basins`, dataset `nrcs-snotel-daily`, dataset `grdc-daily`, `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `waterquality.cq.hysteresis` (Storm-event concentration-discharge hysteresis indices)
- Also accepted by 19 analyses that take any series.
