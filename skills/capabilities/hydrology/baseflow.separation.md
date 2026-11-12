---
name: baseflow.separation
description: Baseflow separation and BFI (Land hydrology).
---

# Baseflow separation and BFI

`baseflow.separation` · Land hydrology · Baseflow separation, recession analysis and event separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[discharge]`
- Out `file`: `series<daily,$s>[discharge]:baseflow`
- Out `bfi`: `table<static,$s>[discharge]:signatures`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (lyne_hollick, eckhardt, ukih, chapman_maxwell, hysep_local, hysep_fixed, hysep_sliding) | `"lyne_hollick"` |  |
| `alpha` | number | `0.925` |  |
| `passes` | integer | `3` |  |
| `bfi_max` | number | `0.8` |  |
| `area_km2` | number |  |  |

## Methods

### Lyne-Hollick digital filter (`bf.lyne_hollick`)
Use when: Default BFI, comparable with CAMELS and most of the literature.

Apply the one-parameter recursive filter (alpha 0.925) in alternating forward and backward passes (three passes by default) to reflected 30-day padded flows, constraining baseflow between zero and total flow; BFI is the ratio of baseflow to total flow volume.
- References: LyneHollick1979 (); NathanMcMahon1990 (); Ladson2013 ()
- Implementations: `python:baseflow.single`, `r:hydrostats::baseflows`
- Validation sources: cross_implementation: hydro-baseflow-separation versus baseflow (PyPI) LH filter on USGS 01646500 (max difference 2e-11 cfs)
- Runs: through `hydro-baseflow-separation` (no separate library entry)

### Eckhardt two-parameter recursive filter (`bf.eckhardt`)
Use when: BFImax by aquifer type is known or can be estimated.

Estimate the recession constant from recession periods and set BFImax by aquifer type (0.80 perennial porous, 0.50 ephemeral porous, 0.25 perennial hard rock) or by backward filtering; apply the two-parameter recursive filter with baseflow not exceeding total flow.
- References: Eckhardt2005 (Eckhardt, K. (2005). How to construct recursive digital filters for baseflow separation. Hydrological Processes, 19(2), 507–515.)
- Implementations: `python:baseflow.single`, `r:FlowScreen::bf_eckhardt`
- Validation sources: cross_implementation: baseflow (PyPI) versus FlowScreen::bf_eckhardt with the same a and BFImax
- Runs: through `hydro-baseflow-separation` (no separate library entry)

### UK Institute of Hydrology smoothed-minima method (BFI) (`bf.ukih`)
Use when: European low-flow practice (lfstat).

Divide the record into non-overlapping 5-day blocks and take each block minimum; a minimum is a turning point when 0.9 times it is less than both neighbouring minima; baseflow is linear interpolation between turning points, capped by total flow.
- References: WMO2008 (Gustard, A., & Demuth, S. (Eds.). (2008). Manual on low-flow estimation and prediction (WMO-No. 1029, Operational Hydrology Report No. 50). World Meteorological Organization.)
- Implementations: `r:lfstat::baseflow`, `python:baseflow.single`
- Validation sources: cross_implementation: lfstat::baseflow versus baseflow (PyPI) UKIH
- Runs: through `hydro-baseflow-separation` (no separate library entry)

### Chapman-Maxwell one-parameter filter (`bf.chapman_maxwell`)
Use when: Comparison with older USGS studies.

Estimate the recession constant k from recession periods; baseflow at each step is the weighted sum k/(2-k) times the previous baseflow plus (1-k)/(2-k) times current flow, capped by total flow.
- References: Chapman1999 (Chapman, T. (1999). A comparison of algorithms for stream flow recession and baseflow separation. Hydrological Processes, 13(5), 701–714.)
- Implementations: `python:baseflow.single`
- Validation sources: package_tests: baseflow (PyPI) example data set
- Runs: through `hydro-baseflow-separation` (no separate library entry)

### HYSEP graphical methods (fixed interval, sliding interval, local minimum) (`bf.hysep`)
Use when: Comparison with older USGS studies.

Set the interval 2N* as the odd integer between 3 and 11 nearest to twice A^0.2 days (A drainage area in mi2); baseflow is the interval minimum (fixed), the centred moving minimum (sliding) or linear interpolation between local minima (local minimum).
- References: SlotoCrouse1996 (Sloto, R. A., & Crouse, M. Y. (1996). HYSEP: A computer program for streamflow hydrograph separation and analysis. U.S. Geological Survey Water-Resources Investigations Report 96-4040.)
- Implementations: `python:baseflow.single`
- Validation sources: cross_implementation: baseflow (PyPI) versus USGS HYSEP program output
- Runs: through `hydro-baseflow-separation` (no separate library entry)

Skills that run this capability: `hydro-baseflow-separation` (validated).

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Call the BFI plausible only when the claim check `bfi_in_range` is true.
- BFI with the filter and its parameters (α, number of passes).
- Figure: hydrograph with baseflow (`figure.timeseries`).

## Pitfalls
- BFI depends on the filter, α and number of passes; compare only BFIs computed with the same settings.
- A filter BFI is not a measured groundwater flux.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `qaqc.streamflow` (Streamflow QA/QC and gap filling), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `streamflow.fdc` (Flow-duration curve), `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `streamflow.timing` (Annual streamflow timing (centre of volume, spring pulse onset)), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `routing.channel` (Channel flood routing of an inflow hydrograph), `waterquality.cq.relationship` (Concentration-discharge relationship: power-law slope, variability ratio, breakpoints), `waterquality.loads` (Daily and annual constituent loads from samples and daily discharge), `waterquality.flow_normalized` (Annual flow-normalized concentration and flux (stationary or generalized flow normalization)), `waterquality.flow_normalized.uncertainty` (Confidence bands on annual flow-normalized concentration and flux), `waterquality.trend` (Change in flow-normalized concentration and flux between years or periods), `waterquality.flow_adjust` (Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests), `waterquality.loads.diagnostics` (Load-model diagnostics: flux bias statistic and residual summaries), `sediment.rating_curve` (Suspended-sediment rating curve and daily sediment concentration and load), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity)), `figure.waterquality` (Water-quality figures: WRTDS concentration surface contours, concentration versus discharge)
- Also accepted by 65 analyses that take any series.
