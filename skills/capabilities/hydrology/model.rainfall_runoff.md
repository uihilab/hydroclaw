---
name: model.rainfall_runoff
description: Rainfall-runoff model simulation with calibration (Land hydrology).
---

# Rainfall-runoff model simulation with calibration

`model.rainfall_runoff` · Land hydrology · Rainfall-runoff models, routing and model skill. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,*>[precipitation,reference_evapotranspiration]`
- In `observed`: `series<daily,$s>[discharge]`
- In `site`: `table<static,$s>[drainage_area]:attributes`
- In `temperature`: `series<daily,*>[air_temperature] (optional)`
- Out `file`: `series<daily,$s>[discharge]:simulated`
- Out `parameters`: `model<static,$s>[discharge]:parameters`
- Out `metrics`: `table<static,$s>[discharge]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `model` | string (gr4j, gr4j_cemaneige, hbv_tuw, sacsma, lstm) | `"gr4j"` |  |
| `warmup_years` | integer | `1` |  |
| `calibration_period` | string[] |  |  |
| `validation_period` | string[] |  |  |
| `objective` | string (kge, nse, nse_sqrt) | `"kge"` |  |

## Methods

### GR4J daily lumped model calibrated by the Michel algorithm (`rr.gr4j`)
Use when: Daily lumped benchmark with four parameters for rain-dominated basins.

Convert observed discharge to mm d-1 with drainage area; run GR4J (production and routing stores, unit hydrographs, groundwater exchange) after a warm-up year; calibrate its four parameters by the Michel local-global search on KGE over the calibration period and evaluate on the validation period.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Perrin2003 (); Coron2017 ()
- Implementations: `r:airGR::RunModel_GR4J`, `r:airGR::Calibration_Michel`
- Validation sources: package_tests: airGR examples on catchment L0123001
- Runs: library script `r/rr.gr4j.R`, tested: Goose Creek VA (USGS 01644000, 332 mi2), NASA POWER daily forcing, Oudin PET: KGE 0.66 calibration 2001-2010, 0.74 validation 2011-2020

### GR4J coupled with the CemaNeige snow module (`rr.gr4j_cemaneige`)
Use when: Snow-affected basins; needs air temperature.

Split the catchment into elevation layers and extrapolate precipitation and temperature to them; run CemaNeige degree-day snow accounting per layer; feed liquid water to GR4J; calibrate the six parameters on KGE.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Valery2014 (Valéry, A., Andréassian, V., & Perrin, C. (2014). 'As simple as possible but not simpler': What is useful in a temperature-based snow-accounting routine? Part 2 – Sensitivity analysis of the Cemaneige snow accounting routine on 380 catchments. Journal of Hydrology, 517, 1176–1187.); Coron2017 ()
- Implementations: `r:airGR::RunModel_CemaNeigeGR4J`
- Validation sources: package_tests: airGR examples (catchment L0123002 with snow)
- Runs: library script `r/rr.gr4j.R`, tested: Goose Creek VA (USGS 01644000), single elevation layer: KGE 0.70 calibration, 0.75 validation

### HBV-type conceptual model (TUWmodel) with global calibration (`rr.hbv_tuw`)
Use when: When snow and soil-moisture routines with a global calibration by differential evolution are wanted.

Run the TUW model (degree-day snow, soil moisture accounting with beta function, upper and lower zone reservoirs, triangular routing) and calibrate its parameters by differential evolution on the objective over the calibration period.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Parajka2007 (Parajka, J., Merz, R., & Blöschl, G. (2007). Uncertainty and multiple objective calibration in regional water balance modelling: Case study in 320 Austrian catchments. Hydrological Processes, 21(4), 435–446.); Lindstrom1997 (Lindström, G., Johansson, B., Persson, M., Gardelin, M., & Bergström, S. (1997). Development and test of the distributed HBV-96 hydrological model. Journal of Hydrology, 201, 272–288.)
- Implementations: `r:TUWmodel::TUWmodel`, `r:DEoptim::DEoptim`
- Validation sources: package_tests: TUWmodel example data
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Sacramento Soil Moisture Accounting model (SAC-SMA) (`rr.sacsma`)
Run the SAC-SMA upper and lower zone tension and free-water stores with percolation demand and unit-hydrograph routing; calibrate parameters globally on the objective.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: NWS_SACSMA (National Weather Service. (2005). Sacramento soil moisture accounting model (SAC-SMA). NWSRFS user manual documentation. NOAA National Weather Service, Office of Hydrologic Development.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### LSTM rainfall-runoff model trained on many basins (`rr.lstm`)
Use when: Many basins with attributes (e.g. CAMELS), including prediction in ungauged basins.

Train a long short-term memory network on sequences of daily forcings and static basin attributes from many basins with an NSE-based loss; evaluate on held-out periods (and basins).
- References: Kratzert2019 (Kratzert, F., Klotz, D., Shalev, G., Klambauer, G., Hochreiter, S., & Nearing, G. (2019). Towards learning universal, regional, and local hydrological behaviors via machine learning applied to large-sample datasets. Hydrology and Earth System Sciences, 23, 5089–5110.); Kratzert2022 (Kratzert, F., Gauch, M., Nearing, G., & Klotz, D. (2022). NeuralHydrology — A Python library for deep learning research in hydrology. Journal of Open Source Software, 7(71), 4050.)
- Implementations: `python:neuralhydrology.nh_run.start_run`
- Validation sources: published: CAMELS-US benchmark scores in Kratzert et al. (2019)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Not in the graph yet
- Physics-informed or hybrid neural networks (water-balance penalty in the loss, mass-conserving LSTMs); the procedure proposed no method id.

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`

## Checks
- Forcing: daily precipitation and ET0 in mm d-1, with temperature for snow models.
- Keep `calibration_period` and `validation_period` separate, after at least one warm-up year.
- For `rr.lstm`, split train, validation and test sets in time and, for claims about ungauged basins, by basin.
- A physics-informed water-balance loss needs P, actual ET and storage change in consistent units; reference ET is not actual ET, so P − ET0 − Q does not close.

## Reporting
- Skill per period (calibration, validation and, for `rr.lstm`, test) from `stats.model_skill`.
- Calibrated parameters with the objective and the algorithm; ensemble spread or parameter intervals when parameters are sampled.
- Figures: observed and simulated hydrographs for the validation period, flow-duration curves of both, and skill by lead time for forecasts.

## Pitfalls
- Simulation with observed forcing is not a forecast; a forecast uses forcing available at issue time. State which one was run.
- Leakage: normalization statistics, gap filling or feature selection computed on the full record inflate test skill; fit them on the training period only.
- Several parameter sets reach the same KGE (equifinality); report parameter uncertainty, not one set as truth.
- Parameters calibrated in wet years may fail in dry years; test on a contrasting validation period.

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-site`, dataset `camels-us-streamflow`, dataset `nldi-nhdplus-basins`, dataset `nrcs-snotel-daily`, dataset `grdc-daily`, `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `qaqc.streamflow` (Streamflow QA/QC and gap filling), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `streamflow.fdc` (Flow-duration curve), `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `streamflow.timing` (Annual streamflow timing (centre of volume, spring pulse onset)), `baseflow.separation` (Baseflow separation and BFI), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `routing.channel` (Channel flood routing of an inflow hydrograph), `waterquality.cq.relationship` (Concentration-discharge relationship: power-law slope, variability ratio, breakpoints), `waterquality.loads` (Daily and annual constituent loads from samples and daily discharge), `waterquality.flow_normalized` (Annual flow-normalized concentration and flux (stationary or generalized flow normalization)), `waterquality.flow_normalized.uncertainty` (Confidence bands on annual flow-normalized concentration and flux), `waterquality.trend` (Change in flow-normalized concentration and flux between years or periods), `waterquality.flow_adjust` (Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests), `waterquality.loads.diagnostics` (Load-model diagnostics: flux bias statistic and residual summaries), `sediment.rating_curve` (Suspended-sediment rating curve and daily sediment concentration and load), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity)), `figure.waterquality` (Water-quality figures: WRTDS concentration surface contours, concentration versus discharge)
- Also accepted by 67 analyses that take any series.
