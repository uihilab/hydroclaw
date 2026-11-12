---
name: fetch.groundwater.levels
description: Groundwater levels at a well (daily values or discrete field readings) (Land hydrology).
---

# Groundwater levels at a well (daily values or discrete field readings)

`fetch.groundwater.levels` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<{interval},point>[groundwater_level]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `interval` | string (daily, instant) | `"daily"` |  |
| `parameter_code` | string | `"62611"` |  |
| `source` | string (usgs, ca_dwr, ngwmn) | `"usgs"` |  |

## Methods

### USGS groundwater levels (`fetch.nwis_groundwater`)
Request daily values (parameter 62611, level above NAVD 88) or discrete field readings for the well; express levels as elevation, converting depth below land surface with the land-surface altitude when only depth is reported; convert ft to m.
- References: USGS_NWIS ()
- Implementations: `r:dataRetrieval::read_waterdata_field_measurements`, `python:dataretrieval.waterdata.get_field_measurements`, `python:dataretrieval.waterdata.get_daily`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

### California DWR periodic groundwater-level measurements (`fetch.ca_dwr_periodic`)
Query the California Natural Resources Agency open-data store for the measurements of a well (site code) in the period; report depth below ground surface and groundwater elevation in feet.
- References: CADWR_GWL (California Department of Water Resources. (2026). Periodic groundwater level measurements [Data set]. California Natural Resources Agency Open Data.)
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

### National Ground-Water Monitoring Network water levels (`fetch.ngwmn`)
Retrieve the water levels that NGWMN providers (USGS and state agencies) publish for a well, harmonized to depth below land surface.
- References: NGWMN (Advisory Committee on Water Information, Subcommittee on Ground Water. (2026). National Ground-Water Monitoring Network data portal [Data set]. U.S. Geological Survey.)
- Implementations: `r:dataRetrieval::readNGWMNlevels`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

Skills that run this capability: `hydro-fetch-groundwater`.

## Datasets

### USGS daily groundwater levels (continuous wells) (`usgs-nwis-groundwater-daily`)
U.S. Geological Survey. U.S. wells with continuous recorders, varies by site–present, daily. Cite USGS_NWIS.

### USGS discrete groundwater-level measurements (`usgs-nwis-groundwater-field`)
U.S. Geological Survey. U.S. wells (about 850,000 sites with readings), 1800s–present, per reading. Cite USGS_NWIS.
- Field readings are irregular and sparse, unlike the daily values from continuous recorders.

### California DWR periodic groundwater-level measurements at a well (`ca-dwr-periodic-gwl`)
California Department of Water Resources. California (about 47,000 wells), some from the early 1900s to present, periodic. Cite CADWR_GWL.

### National Ground-Water Monitoring Network water levels at a well (`usgs-ngwmn-levels`)
U.S. Geological Survey and state agencies (ACWI SOGW). U.S. wells of participating federal, state and local networks, varies by provider, periodic or continuous. Cite NGWMN.

## Where its data come from and go
- Feeds: `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.signatures` (Groundwater hydrograph signatures (Heudorfer et al. index set)), `groundwater.level_statistics` (Annual groundwater-level statistics and the percentile of the latest reading)
- Also accepted by 62 analyses that take any series.
