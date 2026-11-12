---
name: fetch.geo.stac
description: Search a STAC catalogue and load matching assets as a datacube (Planetary Computer by default) (Geospatial).
---

# Search a STAC catalogue and load matching assets as a datacube (Planetary Computer by default)

`fetch.geo.stac` · Geospatial · Elevation, land cover, hydrography and imagery sources. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<*,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `catalog` | string | `"https://planetarycomputer.microsoft.com/api/stac/v1"` |  |
| `collection` | string |  |  |
| `bbox` | number[] |  |  |
| `datetime` | string |  | ISO 8601 interval, e.g. 2020-01-01/2020-12-31 |
| `assets` | string[] |  |  |
| `query` | object |  | STAC query, e.g. {'eo:cloud_cover': {'lt': 20}} |
| `resolution` | number |  |  |
| `crs` | string |  |  |

## Methods

### STAC search and load (pystac-client with odc-stac or stackstac) (`geo.fetch.stac_odc`)
Search the catalogue for items of the collection intersecting the area and time with the property filters; sign asset URLs for the Planetary Computer; load the selected assets into a datacube on a common grid and CRS.
- References: STAC (STAC Contributors. (2024). SpatioTemporal Asset Catalog (STAC) specification. https://stacspec.org/); PlanetaryComputer (Microsoft Open Source, McFarland, M., Emanuele, R., Morris, D., & Augspurger, T. (2022). microsoft/PlanetaryComputer: October 2022. Zenodo.)
- Implementations: `python:odc.stac.load`, `python:stackstac.stack`, `r:rsi::get_stac_data`
- Validation sources: cross_implementation: odc-stac versus stackstac on the same items
- Runs: library script `python/geo.fetch.stac_odc.py`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), modis-10A1-061 NDSI_Snow_Cover 2023-02-01..05 (start/end), native sinusoidal 500 m from asset header: 5 days x 14x44, 8 items, run 2026-11-08; library script `python/geo.fetch.stac_odc.py`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), sentinel-2-l2a B04,B08 datetime 2023-07-01/2023-07-10, query eo:cloud_cover<20, 20 m EPSG:32613: 1 day x 224x301, run 2026-11-08; library script `python/geo.fetch.stac_odc.stackstac.py`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), modis-10A1-061 NDSI_Snow_Cover 2023-02-01..05, crs EPSG:5070 500 m: 5 days x 17x43, 9 s; without crs fails clearly (MODIS items carry no EPSG), run 2026-11-08; library script `python/geo.fetch.stac_odc.stackstac.py`, tested: same code path as geometry (bounds from bbox), run 2026-11-08; library script `r/geo.fetch.stac_odc.R`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), modis-10A1-061 NDSI_Snow_Cover 2023-02-01..05, EPSG:4326: 5 daily bands x 13x60 GeoTIFF, 8 items, 16 s, run 2026-11-08; library script `r/geo.fetch.stac_odc.R`, tested: same code path as geometry (AOI from bbox), run 2026-11-08

## Datasets

### Copernicus DEM GLO-30 (global 30 m digital surface model) (`copernicus-dem-glo30`)
ESA / Copernicus (via Microsoft Planetary Computer). Global land, static (TanDEM-X 2011-2015), 1 arc-second (about 30 m). Cite CopernicusDEM.
- Elevations over rivers and lakes are the water surface at acquisition, not the channel bed.
- A surface model including canopy and buildings: HAND and TWI on it are biased in forests and cities; prefer `usgs-3dep-dem` in the United States.

### ESA WorldCover 10 m global land cover (`esa-worldcover`)
ESA (via Microsoft Planetary Computer). Global land, 2020 and 2021, 10 m. Cite Zanaga2022.
- The 2020 and 2021 maps come from different algorithm versions; differences between them are not land-cover change.

### Landsat Collection 2 Level-2 surface reflectance (Landsat 4-9) (`landsat-c2-l2`)
USGS (via Microsoft Planetary Computer). Global land, 1982-present, 30 m, 16-day revisit per satellite. Cite Crawford2023, PlanetaryComputer.
- Apply the scale and offset before any index: reflectance = DN × 0.0000275 − 0.2; check the item metadata.
- Landsat 7 images after May 2003 have scan-line gaps (SLC-off); composite or exclude them.

### Sentinel-2 Level-2A surface reflectance (`sentinel-2-l2a`)
ESA Copernicus (via Microsoft Planetary Computer). Global land and coastal waters, 2015-present, 10-60 m, 5-day revisit. Cite Drusch2012, PlanetaryComputer.
- From processing baseline 04.00 the reflectance carries a −1000 offset; apply it before any index and check the item metadata.
- SWIR bands are at 20 m and visible and NIR bands at 10 m; state the common resolution chosen when loading.

### MODIS/Terra Vegetation Indices 16-day 250 m (MOD13Q1, version 6.1) (`modis-mod13q1-ndvi`)
NASA LP DAAC (via Microsoft Planetary Computer). Global land, 2000-present, 250 m, 16-day composites. Cite Huete2002, PlanetaryComputer.

### JRC Global Surface Water occurrence (1984-2021) (`jrc-global-surface-water`)
European Commission JRC / Google (via Microsoft Planetary Computer). Global, 1984-2021 summary, 30 m. Cite Pekel2016.
