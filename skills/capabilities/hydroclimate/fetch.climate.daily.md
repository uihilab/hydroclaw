---
name: fetch.climate.daily
description: Daily climate (P, T, PET, radiation, wind, humidity) at a point (Hydroclimatology and land–atmosphere).
---

# Daily climate (P, T, PET, radiation, wind, humidity) at a point

`fetch.climate.daily` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<daily,point>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `lat` | number |  |  |
| `lon` | number |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `variables` | string[] |  |  |
| `product` | string (open-meteo, daymet, gridmet) | `"open-meteo"` |  |

## Methods

### Point time series from climate web services (`fetch.point_service`)
Request daily values for the nearest grid cell of the chosen product (Open-Meteo ERA5-based archive, Daymet, gridMET) for the period; convert to canonical units and name columns by variable id.
- References: OpenMeteo (); Thornton2021 (Thornton, P. E., Shrestha, R., Thornton, M., Kao, S.-C., Wei, Y., & Wilson, B. E. (2021). Gridded daily weather data for North America with comprehensive uncertainty quantification. Scientific Data, 8, 190.); Abatzoglou2013 (Abatzoglou, J. T. (2013). Development of gridded surface meteorological data for ecological applications and modelling. International Journal of Climatology, 33(1), 121–131.)
- Implementations: `python:openmeteo_requests.Client`, `python:pydaymet.get_bycoords`, `python:pygridmet.get_bycoords`, `r:daymetr::download_daymet`, `node:hydro.data.retrieve`
- Runs: through `hydro-open-meteo-fetch` (no separate library entry)

Skills that run this capability: `hydro-open-meteo-fetch`.

## Datasets

### Open-Meteo historical weather archive (ERA5-based) at a point (`open-meteo-archive`)
Open-Meteo. Global, 1940–present, daily at the nearest reanalysis cell. Cite OpenMeteo, Hersbach2020.
