---
name: drought.index.eddi
description: Evaporative Demand Drought Index (Hydroclimatology and land–atmosphere).
---

# Evaporative Demand Drought Index

`drought.index.eddi` · Hydroclimatology and land–atmosphere · Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[reference_evapotranspiration]`
- Out `file`: `$k<$t,$s>[drought_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `scale` | integer |  | Accumulation window in time steps (weeks or months) |
| `calibration_start` | string |  |  |
| `calibration_end` | string |  |  |

## Methods

### EDDI by empirical ranking of accumulated evaporative demand (`eddi.nonparametric`)
Accumulate reference ET over the window; rank the accumulations of each calendar period across the calibration years; convert ranks to probabilities with the Tukey plotting position and to standard normal values with the Hastings inverse-normal approximation (positive EDDI means drier).
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Hobbins2016 (Hobbins, M. T., Wood, A., McEvoy, D. J., Huntington, J. L., Morton, C., Anderson, M., & Hain, C. (2016). The Evaporative Demand Drought Index. Part I: Linking drought evolution to variations in evaporative demand. Journal of Hydrometeorology, 17(6), 1745–1761.); McEvoy2016 (McEvoy, D. J., Huntington, J. L., Hobbins, M. T., Wood, A., Morton, C., Anderson, M., & Hain, C. (2016). The Evaporative Demand Drought Index. Part II: CONUS-wide assessment against common drought indicators. Journal of Hydrometeorology, 17(6), 1763–1779.)
- Implementations: `python:climate_indices.indices.eddi`
- Validation sources: published: NOAA PSL EDDI product
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, dataset `gridmet`, `et.reference` (Reference evapotranspiration from daily weather by combination equations (FAO-56, ASCE standardized, Penman)), `et.reference.radiation` (Reference or potential evapotranspiration from radiation and temperature (Priestley–Taylor, Abtew)), `et.reference.temperature` (Reference or potential evapotranspiration from temperature only (Hargreaves, Thornthwaite, Hamon, Oudin))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
