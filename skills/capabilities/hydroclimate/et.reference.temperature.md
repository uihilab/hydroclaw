---
name: et.reference.temperature
description: Reference or potential evapotranspiration from temperature only (Hargreaves, Thornthwaite, Hamon, Oudin) (Hydroclimatology and land–atmosphere).
---

# Reference or potential evapotranspiration from temperature only (Hargreaves, Thornthwaite, Hamon, Oudin)

`et.reference.temperature` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[air_temperature_max,air_temperature_min]`
- Out `file`: `$k<$t,$s>[reference_evapotranspiration]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |

## Methods

### Hargreaves–Samani (`pet.hargreaves`)
Use when: Radiation and wind are missing, e.g. for SPEI inputs; daily or monthly.

ET0 = 0.0023 · Ra · (Tmean + 17.8) · sqrt(Tmax − Tmin), with extraterrestrial radiation Ra from latitude and day of year (in evaporation-equivalent units); daily or monthly.
- References: HargreavesSamani1985 (); Allen1998 ()
- Implementations: `python:pyet.hargreaves`, `r:SPEI::hargreaves`, `python:climate_indices.eto.eto_hargreaves`, `python:xclim.indicators.convert.potential_evapotranspiration`, `node:hydro.analyze.hydro.ETHargreaves`
- Validation sources: cross_implementation: pyet versus SPEI::hargreaves and climate_indices
- Runs: package call `SPEI::hargreaves`, tested: 2026-11-09, generic caller through the runner: NOAA nClimDiv division 1609 (Louisiana) monthly Tmax and Tmin 1951-2020, latitude 30; 840 months within 5e-5 mm of the reference

### Thornthwaite (monthly) (`pet.thornthwaite`)
Use when: Only monthly mean temperature is available, e.g. long historical records.

From monthly mean temperature compute the annual heat index and exponent; unadjusted PET from Thornthwaite's power law; adjust for day length and days in month from latitude. Monthly data only.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Thornthwaite1948 (Thornthwaite, C. W. (1948). An approach toward a rational classification of climate. Geographical Review, 38(1), 55–94.)
- Implementations: `r:SPEI::thornthwaite`, `python:climate_indices.eto.eto_thornthwaite`, `python:xclim.indicators.convert.potential_evapotranspiration`, `node:hydro.analyze.hydro.ETThornthwaite`
- Validation sources: cross_implementation: SPEI::thornthwaite versus climate_indices eto_thornthwaite
- Runs: package call `SPEI::thornthwaite`, tested: 2026-11-09, generic caller through the runner: NOAA nClimDiv division 1609 (Louisiana) monthly mean temperature 1951-2020, latitude 30; 840 months within 5e-5 mm of the reference

### Hamon (`pet.hamon`)
Use when: Forcing for rainfall-runoff models.

Daily PET is proportional to the square of day length and to saturated vapour density at mean air temperature, with Hamon's empirical coefficient.
- References: Hamon1961 (Hamon, W. R. (1961). Estimating potential evapotranspiration. Journal of the Hydraulics Division, 87(3), 107–120.)
- Implementations: `python:pyet.hamon`, `r:Evapotranspiration::ET.Hamon`
- Validation sources: cross_implementation: pyet versus Evapotranspiration::ET.Hamon
- Runs: library script `python/et.pyet.py`, tested: 2026-11-09, through the runner: gridMET daily cell at 30.03N 90.14W (Hydro-climate_impact study data), 1995-01-01 to 2026-10-28; 2.86 mm/day (1,044 mm/yr) with pyet method 2. No reference series on disk; pyet method 0 (Oudin form, k = 1) gives 1,673 mm/yr and is not used

### Oudin (`pet.oudin`)
Use when: Forcing for rainfall-runoff models.

PET = Ra/(λρ) · (Tmean + 5)/100 when Tmean + 5 > 0, else zero, with Ra the extraterrestrial radiation from latitude and day of year.
- References: Oudin2005 (Oudin, L., Hervieu, F., Michel, C., Perrin, C., Andréassian, V., Anctil, F., & Loumagne, C. (2005). Which potential evapotranspiration input for a lumped rainfall–runoff model? Part 2—Towards a simple and efficient potential evapotranspiration model for rainfall–runoff modelling. Journal of Hydrology, 303(1–4), 290–306.)
- Implementations: `python:pyet.oudin`
- Validation sources: package_tests: pyet test suite
- Runs: library script `python/et.pyet.py`, tested: 2026-11-09, through the runner: gridMET daily cell at 30.03N 90.14W (Hydro-climate_impact study data), 1995-01-01 to 2026-10-28; 3.61 mm/day mean. No reference series on disk

## Pitfalls
- Hargreaves overestimates in humid regions and underestimates under strong advection; say so when it substitutes for FAO-56.
- Thornthwaite is monthly and temperature-only; it underestimates in arid climates and must not be mixed with daily methods.

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `nclimdiv`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `prism-daily`, dataset `daymet`, dataset `gridmet`, dataset `cmip6-pangeo-monthly`, dataset `cmip6-pangeo-daily`, dataset `camels-us-forcing-daymet`, `climate.heatwave` (Heat-wave events and annual heat-wave indices (number, frequency, duration, magnitude, amplitude))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
- Feeds: `drought.index.eddi` (Evaporative Demand Drought Index)
