---
name: fetch.geo.earthdata
description: NASA Earthdata granules by short name (CMR search and download) (Geospatial).
---

# NASA Earthdata granules by short name (CMR search and download)

`fetch.geo.earthdata` · Geospatial · Elevation, land cover, hydrography and imagery sources. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<*,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `short_name` | string |  |  |
| `version` | string |  |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### NASA CMR search and download with earthaccess (`geo.fetch.earthaccess`)
Authenticate with Earthdata Login credentials already configured on the machine; search CMR by short name, version, area and time; download the granules and read the requested science dataset.
- References: earthaccess (Barrett, A., Battisto, C., Bourbeau, J., Fisher, M., Kaufman, D., Lopez, L., et al. (2024). earthaccess: Python library to search, download or stream NASA Earth science data. NSIDC.)
- Implementations: `python:earthaccess.search_data`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### MODIS/Terra Snow Cover Daily L3 Global 500 m (MOD10A1, version 6.1), NDSI snow cover (`modis-mod10a1-snow`)
NASA NSIDC DAAC. Global, 2000-present, 500 m daily. Access needs credentials (earthdata). Cite HallRiggs2021mod10a1, earthaccess.
- NDSI snow cover runs from 0 to 100 with flag codes above 100; scale to 0–1 and mask flags before `rs.snow.cover_fraction`.
