---
name: fetch.groundwater.sites
description: Wells in an area with their depth, aquifer and land-surface altitude (Land hydrology).
---

# Wells in an area with their depth, aquifer and land-surface altitude

`fetch.groundwater.sites` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,stations>[groundwater_level]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `source` | string (usgs, ca_dwr) | `"usgs"` |  |
| `aquifer` | string |  |  |

## Methods

### USGS groundwater sites with construction and aquifer (`fetch.nwis_groundwater_sites`)
List wells (site type GW) in the box with location, land-surface altitude, well depth, local and national aquifer codes.
- References: USGS_NWIS ()
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

### California DWR groundwater stations (`fetch.ca_dwr_stations`)
List DWR monitoring wells in the box with ground-surface elevation, well depth, use and basin.
- References: CADWR_GWL (California Department of Water Resources. (2026). Periodic groundwater level measurements [Data set]. California Natural Resources Agency Open Data.)
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

Skills that run this capability: `hydro-fetch-groundwater`.

## Datasets

### USGS groundwater sites (wells) with depth and aquifer (`usgs-groundwater-sites`)
U.S. Geological Survey. U.S. and territories, static, per well. Cite USGS_NWIS.

## Where its data come from and go
- Feeds: `groundwater.well_trends` (Trends at many wells with field significance (Mann-Kendall, Sen slope, false discovery rate))
- Also accepted by 25 analyses that take any series.
