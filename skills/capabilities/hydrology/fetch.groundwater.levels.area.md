---
name: fetch.groundwater.levels.area
description: Groundwater levels of the wells in an area (continuous records or field readings) (Land hydrology).
---

# Groundwater levels of the wells in an area (continuous records or field readings)

`fetch.groundwater.levels.area` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<{interval},stations>[groundwater_level]`
- Out `sites`: `table<static,stations>[groundwater_level]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  | west, south, east, north (decimal degrees) |
| `start` | string |  |  |
| `end` | string |  |  |
| `interval` | string (daily, instant) | `"instant"` |  |
| `parameter_code` | string | `"72019"` |  |
| `source` | string (usgs, ca_dwr) | `"usgs"` |  |
| `min_measurements` | integer | `10` |  |
| `max_sites` | integer | `200` |  |
| `aquifer` | string |  | National aquifer code to keep (USGS) |

## Methods

### USGS groundwater levels of the wells in a bounding box (`fetch.nwis_groundwater_area`)
List groundwater sites in the box from the Water Data API, retrieve their field readings or daily values for the parameter in the period, and keep wells with at least the minimum number of readings.
- References: USGS_NWIS ()
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

### California DWR measurements of the wells in a bounding box (`fetch.ca_dwr_periodic_area`)
Select the DWR stations inside the box and retrieve their periodic measurements in the period.
- References: CADWR_GWL (California Department of Water Resources. (2026). Periodic groundwater level measurements [Data set]. California Natural Resources Agency Open Data.)
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

Skills that run this capability: `hydro-fetch-groundwater`.

## Datasets

### USGS groundwater-level field readings of the wells in an area (`usgs-groundwater-field-area`)
U.S. Geological Survey. U.S. wells measured by the USGS and cooperators, varies by well, some from the early 1900s, periodic (field visits). Cite USGS_NWIS.
- Field readings are irregular and sparse, unlike the daily values from continuous recorders.

### USGS daily groundwater levels of the continuously recorded wells in an area (`usgs-groundwater-daily-area`)
U.S. Geological Survey. U.S. wells with continuous recorders, varies by well, daily. Cite USGS_NWIS.

### California DWR periodic groundwater-level measurements of the wells in an area (`ca-dwr-periodic-gwl-area`)
California Department of Water Resources. California, some from the early 1900s to present, periodic. Cite CADWR_GWL.

## Where its data come from and go
- Feeds: `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.signatures` (Groundwater hydrograph signatures (Heudorfer et al. index set)), `groundwater.level_statistics` (Annual groundwater-level statistics and the percentile of the latest reading), `groundwater.well_trends` (Trends at many wells with field significance (Mann-Kendall, Sen slope, false discovery rate))
- Also accepted by 72 analyses that take any series.
