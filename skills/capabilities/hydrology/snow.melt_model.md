---
name: snow.melt_model
description: Snow accumulation and melt model (SWE from precipitation and temperature) (Land hydrology).
---

# Snow accumulation and melt model (SWE from precipitation and temperature)

`snow.melt_model` · Land hydrology · Snowmelt models and snowpack metrics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[precipitation,air_temperature]`
- In `observed`: `series<daily,*>[snow_water_equivalent] (optional)`
- Out `file`: `series<daily,$s>[snow_water_equivalent]:simulated`
- Out `parameters`: `model<static,$s>[snow_water_equivalent]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `melt_factor` | number |  | mm degC-1 d-1 |
| `threshold_temp` | number | `0` |  |
| `elevation_layers` | integer | `5` |  |

## Methods

### Degree-day snow accumulation and melt (CemaNeige) (`snow.degree_day`)
Partition precipitation into snow and rain by air temperature; accumulate snow; melt at a degree-day factor times temperature above the threshold, limited by the snowpack and modulated by a cold-content state; calibrate the factors against observed SWE when given.
- References: Hock2003 (Hock, R. (2003). Temperature index melt modelling in mountain areas. Journal of Hydrology, 282, 104–115.); Valery2014 (Valéry, A., Andréassian, V., & Perrin, C. (2014). 'As simple as possible but not simpler': What is useful in a temperature-based snow-accounting routine? Part 2 – Sensitivity analysis of the Cemaneige snow accounting routine on 380 catchments. Journal of Hydrology, 517, 1176–1187.)
- Implementations: `r:airGR::RunModel_CemaNeige`
- Validation sources: package_tests: airGR CemaNeige examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### SNOW-17 temperature-index snow model (`snow.snow17`)
Run SNOW-17: seasonally varying melt factors, rain-on-snow energy balance, heat deficit, liquid-water holding capacity and areal depletion curve; calibrate the major parameters against observed SWE or streamflow.
- References: Anderson2006 (Anderson, E. (2006). Snow accumulation and ablation model – SNOW-17. NWSRFS user documentation. NOAA National Weather Service.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `camels-us-forcing-daymet`, dataset `nrcs-snotel-daily`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `snow.metrics` (Annual snowpack metrics (peak SWE and date, melt-out date, snow duration, melt rate))
- Also accepted by 67 analyses that take any series.
