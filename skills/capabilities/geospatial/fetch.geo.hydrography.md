---
name: fetch.geo.hydrography
description: Hydrography vectors: NHDPlus HR flowlines and catchments, WBD hydrologic units (Geospatial).
---

# Hydrography vectors: NHDPlus HR flowlines and catchments, WBD hydrologic units

`fetch.geo.hydrography` · Geospatial · Elevation, land cover, hydrography and imagery sources. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `geometry<static,region>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `layer` | string (flowline, catchment, waterbody, huc2, huc4, huc6, huc8, huc10, huc12) |  |  |
| `bbox` | number[] |  |  |
| `huc` | string |  |  |

## Methods

### NHDPlus HR and WBD web services (`geo.fetch.nhd_wbd`)
Query the NHDPlus High Resolution or Watershed Boundary Dataset map services by area or HUC and return the layer as GeoJSON.
- References: Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.); Moore2019nhdhr (Moore, R. B., McKay, L. D., Rea, A. H., Bondelid, T. R., Price, C. V., Dewald, T. G., & Johnston, C. M. (2019). User's guide for the National Hydrography Dataset Plus (NHDPlus) High Resolution. U.S. Geological Survey Open-File Report 2019-1096.); WBD2013 (U.S. Geological Survey & U.S. Department of Agriculture, Natural Resources Conservation Service. (2013). Federal standards and procedures for the National Watershed Boundary Dataset (WBD) (4th ed.). U.S. Geological Survey Techniques and Methods, book 11, chap. A3.)
- Implementations: `python:pynhd.NHDPlusHR`, `python:pygeohydro.WBD`, `r:nhdplusTools::get_huc`, `r:nhdplusTools::get_nhdplushr`
- Runs: library script `python/geo.fetch.nhd_wbd.py`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), layer flowline: 188 NHDPlus HR flowlines, 12 s, run 2026-11-08; library script `python/geo.fetch.nhd_wbd.py`, tested: same code path as the bbox and huc variants (area from GeoJSON); flowline by bbox and catchment by huc tested, run 2026-11-08; library script `python/geo.fetch.nhd_wbd.py`, tested: HUC12 101900050403, layer catchment: 559 NHDPlus HR catchments, 52 s; layer huc8 fails with a pointer to the pygeohydro implementation, run 2026-11-08; library script `python/geo.fetch.nhd_wbd.pygeohydro.py`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), layer huc12: 4 WBD HUC12s (1019000503/04xx), 11 s, run 2026-11-08; library script `python/geo.fetch.nhd_wbd.pygeohydro.py`, tested: same code path as bbox (area from GeoJSON); bbox and huc tested, run 2026-11-08; library script `python/geo.fetch.nhd_wbd.pygeohydro.py`, tested: huc 1019000502, layer huc10: 1 WBD unit, run 2026-11-08; library script `r/geo.fetch.nhd_wbd.R`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO): layer flowline 189 flowlines via get_nhdplushr (downloads the 382 MB HU4 1019 GDB, 82 s); layer huc12 4 units via get_huc, 10 s, run 2026-11-08; library script `r/geo.fetch.nhd_wbd.R`, tested: same code path as bbox (area from GeoJSON), run 2026-11-08; library script `r/geo.fetch.nhd_wbd.R`, tested: huc 1019000502, layer huc10: 1 unit via get_huc, 10 s, run 2026-11-08

## Datasets

### NHDPlus High Resolution flowlines, catchments and waterbodies (`nhdplus-hr`)
USGS. United States, static, 1:24,000 or better. Cite Moore2019nhdhr.

### Watershed Boundary Dataset hydrologic units (HUC-2 to HUC-12) (`wbd-huc`)
USGS and USDA-NRCS. United States, static. Cite WBD2013.

## Where its data come from and go
- Feeds: `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon), `groundwater.storage_change` (Groundwater storage change from mapped head change and storage coefficient), `transform.domain_mean` (Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)), `geo.zonal_stats` (Zonal statistics of a raster over polygons)
- Also accepted by 20 analyses that take any series.
