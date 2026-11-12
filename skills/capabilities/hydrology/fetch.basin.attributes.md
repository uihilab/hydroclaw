---
name: fetch.basin.attributes
description: Static basin attributes for many gages (topography, climate, soils, land cover, human influence) (Land hydrology).
---

# Static basin attributes for many gages (topography, climate, soils, land cover, human influence)

`fetch.basin.attributes` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,stations>[]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `sites` | string[] |  |  |
| `product` | string (camels, gages2, nldi) |  |  |
| `attributes` | string[] |  |  |

## Methods

### CAMELS-US catchment attributes (`fetch.camels_attributes`)
Read the CAMELS-US attribute tables (topography, climate, hydrology, soil, vegetation, geology) and join them on gauge id.
- References: Addor2017 (Addor, N., Newman, A. J., Mizukami, N., & Clark, M. P. (2017). The CAMELS data set: Catchment attributes and meteorology for large-sample studies. Hydrology and Earth System Sciences, 21, 5293–5313.)
- Implementations: `python:pygeohydro.get_camels`, `python:neuralhydrology.datasetzoo.camelsus.load_camels_us_attributes`
- Validation sources: cross_implementation: pygeohydro versus neuralhydrology attribute tables
- Runs: library script `python/fetch.camels_attributes.py`, tested: CAMELS gauges 01013500 and 01491000, 60 attributes each, 10 s, run 2026-11-08

### NHDPlus catchment characteristics through the NLDI (`fetch.nldi_characteristics`)
Index each gage to its NHDPlus COMID through the NLDI and request the total-upstream (or local) catchment characteristics.
- References: USGS_NLDI (U.S. Geological Survey. (n.d.). Hydro Network-Linked Data Index (NLDI). USGS Water Data for the Nation blog.); Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.)
- Implementations: `python:pynhd.NLDI.get_characteristics`
- Runs: library script `python/fetch.nldi_characteristics.py`, tested: USGS-01491000 -> COMID 9407484, 16 default TOT_ characteristics (TOT_BASIN_AREA 300.7 km2); point 38.9972,-75.7858 -> same COMID, 2 attributes, 11 s; run 2026-11-08; library script `python/fetch.nldi_characteristics.py`, tested: USGS-01491000 -> COMID 9407484, 16 default TOT_ characteristics (TOT_BASIN_AREA 300.7 km2); point 38.9972,-75.7858 -> same COMID, 2 attributes, 11 s; run 2026-11-08

## Datasets

### CAMELS-US catchment attributes (671 basins) (`camels-us-attributes`)
NCAR. 671 minimally disturbed CONUS basins, static (climate indices 1989–2009). Cite Addor2017.

### GAGES-II basin characteristics and reference/non-reference classification (`gages2-attributes`)
U.S. Geological Survey. 9,322 U.S. streamgages, static (circa 2009). Cite Falcone2011.
