---
name: et.actual.complementary
description: Actual evapotranspiration from routine weather by the complementary relationship (Hydroclimatology and land–atmosphere).
---

# Actual evapotranspiration from routine weather by the complementary relationship

`et.actual.complementary` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[air_temperature_max,air_temperature_min,relative_humidity,wind_speed,shortwave_radiation]`
- Out `file`: `series<daily,$s>[evapotranspiration]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `elevation` | number |  |  |

## Methods

### Advection–aridity model (Brutsaert–Stricker) (`aet.advection_aridity`)
Actual ET is twice the Priestley–Taylor wet-environment evaporation minus the Penman potential evaporation, following the complementary relationship.
- References: BrutsaertStricker1979 (Brutsaert, W., & Stricker, H. (1979). An advection-aridity approach to estimate actual regional evapotranspiration. Water Resources Research, 15(2), 443–450.); Guo2016 (Guo, D., Westra, S., & Maier, H. R. (2016). An R package for modelling actual, potential and reference evapotranspiration. Environmental Modelling & Software, 78, 216–224.)
- Implementations: `r:Evapotranspiration::ET.BrutsaertStrickler`
- Validation sources: package_tests: Evapotranspiration package examples (processeddata)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Morton's complementary relationship areal evapotranspiration (CRAE) (`aet.morton_crae`)
Iteratively solve for the equilibrium temperature at which the energy-balance and vapour-transfer equations agree; potential and wet-environment evaporation follow from it, and areal ET is their complementary difference.
- References: Morton1983 (Morton, F. I. (1983). Operational estimates of areal evapotranspiration and their significance to the science and practice of hydrology. Journal of Hydrology, 66(1–4), 1–76.); Guo2016 (Guo, D., Westra, S., & Maier, H. R. (2016). An R package for modelling actual, potential and reference evapotranspiration. Environmental Modelling & Software, 78, 216–224.)
- Implementations: `r:Evapotranspiration::ET.MortonCRAE`
- Validation sources: package_tests: Evapotranspiration package examples (processeddata)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Szilagyi–Jozsa complementary relationship (`aet.szilagyi_jozsa`)
Estimate the wet-surface temperature from the Bowen-ratio relationship, compute wet-environment evaporation with Priestley–Taylor at that temperature, and obtain actual ET as twice wet-environment evaporation minus Penman potential evaporation.
- References: SzilagyiJozsa2008 (Szilagyi, J., & Jozsa, J. (2008). New findings about the complementary relationship-based evaporation estimation methods. Journal of Hydrology, 354(1–4), 171–186.); Guo2016 (Guo, D., Westra, S., & Maier, H. R. (2016). An R package for modelling actual, potential and reference evapotranspiration. Environmental Modelling & Software, 78, 216–224.)
- Implementations: `r:Evapotranspiration::ET.SzilagyiJozsa`
- Validation sources: package_tests: Evapotranspiration package examples (processeddata)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `open-meteo-archive`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `balance.catchment` (Catchment water balance)
- Also accepted by 64 analyses that take any series.
