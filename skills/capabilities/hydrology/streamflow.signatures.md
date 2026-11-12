---
name: streamflow.signatures
description: Hydrologic signatures (CAMELS / TOSSH sets) per gage (Land hydrology).
---

# Hydrologic signatures (CAMELS / TOSSH sets) per gage

`streamflow.signatures` · Land hydrology · Streamflow QA, flow-duration curves, signatures and timing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- In `precipitation`: `series<daily,*>[precipitation] (optional)`
- In `site`: `table<static,$s>[drainage_area]:attributes (optional)`
- Out `file`: `table<static,$s>[discharge]:signatures`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `set` | string (camels, tossh_basic, annual_stats) | `"camels"` |  |
| `year_start_month` | integer | `10` |  |

## Methods

### CAMELS signature set (Addor et al.) (`sig.camels`)
Use when: Cross-basin comparison and large-sample studies.

From daily flow (and precipitation and area where available) compute mean daily runoff, runoff ratio, streamflow precipitation elasticity, slope of the FDC between the 33rd and 66th percentiles, baseflow index (Lyne-Hollick), half-flow date, Q5 and Q95, high- and low-flow frequency and duration, zero-flow frequency, following the CAMELS definitions.
- References: Addor2018 (Addor, N., Nearing, G., Prieto, C., Newman, A. J., Le Vine, N., & Clark, M. P. (2018). A ranking of hydrological signatures based on their predictability in space. Water Resources Research, 54, 8792–8812.); Addor2017 (Addor, N., Newman, A. J., Mizukami, N., & Clark, M. P. (2017). The CAMELS data set: Catchment attributes and meteorology for large-sample studies. Hydrology and Earth System Sciences, 21, 5293–5313.)
- Implementations: `python:hydrosignatures.HydroSignatures`
- Validation sources: published: CAMELS-US hydrological signatures file (camels_hydro) for the same gauges and period
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### TOSSH signature set (Gnann et al.) (`sig.tossh`)
Compute the TOSSH basic set (magnitude, variability, timing, FDC, baseflow, recession and event signatures) with the toolbox's documented definitions and default parameters.
- References: Gnann2021 (Gnann, S. J., Coxon, G., Woods, R. A., Howden, N. J. K., & McMillan, H. K. (2021). TOSSH: A toolbox for streamflow signatures in hydrology. Environmental Modelling & Software, 138, 104983.)
- Validation sources: package_tests: TOSSH workflow examples on CAMELS-GB data
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Annual and long-term streamflow statistics (fasstr) (`sig.annual_stats`)
For each water year compute mean, median, minimum, maximum, percentiles, n-day minima and maxima and annual runoff yield; summarize the long-term distribution of each statistic.
- Implementations: `r:fasstr::calc_all_annual_stats`
- Validation sources: package_tests: fasstr examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-site`, dataset `camels-us-streamflow`, dataset `camels-us-forcing-daymet`, dataset `nldi-nhdplus-basins`, dataset `nrcs-snotel-daily`, dataset `grdc-daily`, `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
