---
name: fetch.geo.dem
description: Digital elevation model for an area (USGS 3DEP) (Geospatial).
---

# Digital elevation model for an area (USGS 3DEP)

`fetch.geo.dem` · Geospatial · Elevation, land cover, hydrography and imagery sources. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<static,grid>[elevation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `geometry` | string |  | GeoJSON polygon |
| `resolution` | number | `30` | metres |
| `crs` | string | `"EPSG:5070"` |  |

## Methods

### USGS 3DEP elevation service (`geo.fetch.3dep`)
Request the 3DEP seamless DEM for the area at the requested resolution from the 3DEP elevation service, mosaicked and reprojected to the target CRS; elevations are metres above NAVD88.
- References: Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.); USGS_3DEP (U.S. Geological Survey. (2024). 3D Elevation Program (3DEP). https://www.usgs.gov/3d-elevation-program)
- Implementations: `python:py3dep.get_dem`, `r:elevatr::get_elev_raster`
- Runs: library script `python/geo.fetch.3dep.py`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), 30 m EPSG:5070: 69821 cells, 1749-3517 m, 25 s, run 2026-11-08; library script `python/geo.fetch.3dep.py`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), 30 m EPSG:5070: 169x212 grid, 29474 cells, 2056-2737 m, 21 s, run 2026-11-08; library script `r/geo.fetch.3dep.R`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), 30 m EPSG:5070 (AWS tiles z12): 70460 cells, 1746-3515 m, 12 s, run 2026-11-08; library script `r/geo.fetch.3dep.R`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), 30 m EPSG:5070 (z13): 29538 cells, 2054-2743 m, 10 s, run 2026-11-08

## Datasets

### USGS 3D Elevation Program seamless DEM (1/3 arc-second, about 10 m; 1 m where lidar exists) (`usgs-3dep-dem`)
USGS. United States and territories, static (compiled from 1990s-present sources), 1 m to 1 arc-second. Cite USGS_3DEP.
- Elevations over rivers and lakes are the water surface at acquisition, not the channel bed.

## Where its data come from and go
- Feeds: `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)), `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.flow.accumulation` (Flow accumulation (upslope cells or specific contributing area)), `geo.terrain.hand` (Height above nearest drainage (HAND)), `geo.terrain.slope` (Slope and aspect from a DEM), `geo.terrain.curvature` (Terrain curvature (total, profile and plan)), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `flood.inundation.simulation` (Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall), `figure.animation` (Animation of a gridded field over time (flood depth, snow cover, vegetation or water index, land cover across years))
- Also accepted by 32 analyses that take any series.
