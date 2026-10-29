---
name: hydro-spatial
description: Use for basin delineation, clipping, regridding, domain means, zonal statistics, station extraction, and reprojection of grids and polygons.
---

# Spatial operations

## Tools
- Study geometry: `scope.geometry` (sites and area from `set_scope`).
- Basins: `geo.basin.delineate` (method `basin.nldi`, NHDPlus V2 basin of a gage or point; catalog `py-pynhd`; params `site`, `lat`, `lon`, `snap_distance_m`), or from a DEM: `fetch.geo.dem` → `geo.dem.condition` → `geo.flow.direction` → `geo.flow.accumulation` → `geo.streams.extract` → `geo.basin.delineate.dem` (params `outlet` [lon, lat], `snap_distance`).
- Hydrography: `fetch.geo.hydrography` (NHDPlus HR flowlines, WBD HUC polygons).
- Grids: `transform.domain_mean` (skill `hydro-dataset-aggregate`; params `bbox`, `weights` `coslat` | `cell_area` | `fractional_overlap`), `geo.raster.mosaic_clip` (`all_touched`), `transform.regrid` (`method` `conservative` | `bilinear` | `nearest`, `resolution`; catalog `py-xarray-regrid`), `transform.point_extract` (`method` `nearest` | `bilinear`), `geo.zonal_stats` (`stats`; catalog `py-rasterstats`).
- Projections: `geo.reproject.raster`, `geo.reproject.vector`. Station to grid: `spatial.interpolation`.
- Data the user already has: `hydro register_dataset` (used in place), then the steps above.
- Sequence: `find_tools "<operation>"` → `plan_study` (the planner inserts these transforms between fetch and analysis; use `forEach` over domains or datasets) → `run_plan`.

## Choosing a method
| Task | Option | When to use | References |
|---|---|---|---|
| Gaged basin, CONUS | `basin.nldi` | USGS gage or point on the NHDPlus network | Chegini2021 |
| Ungaged or outside NHDPlus | `geo.watershed.d8` on a conditioned DEM | Custom outlets, non-U.S. sites | Jenson1991, OCallaghanMark1984 |
| DEM conditioning | `geo.dem.fill_priority_flood`, `geo.dem.breach_least_cost` | Fill by default; breach where roads or culverts dam flow | Barnes2014, Lindsay2016breach |
| Flow direction | `geo.fdir.d8`, `geo.fdir.dinf` | D8 for delineation; D-infinity for dispersion on hillslopes | OCallaghanMark1984, Tarboton1997 |
| Regrid fluxes (P, ET) | `regrid.xesmf`, `conservative` | Preserves area totals | none verified |
| Regrid states (T, q) | `regrid.xesmf`, `bilinear` | Smooth fields | none verified |
| Domain mean | `domain_mean.coslat` | Lat/lon grids; `cell_area` for projected grids; `fractional_overlap` for small basins | none verified |
| Zonal statistics | `zonal.rasterstats` | Many polygons over one raster (static attributes) | none verified |
| Reprojection | `geo.reproject.warp`, `geo.reproject.proj` | CRS changes | Snyder1987 |

## Data and checks
- Every grid and polygon has an explicit CRS. Compute areas and snap distances in a projected, equal-area CRS (metres), not degrees.
- Compare the delineated drainage area with the NWIS value (`fetch.site.metadata`). A difference above about 10% usually means the outlet snapped to the wrong flowline.
- Count the grid cells inside each domain. With fewer than about 10 cells, use `fractional_overlap` weights and report the count.
- Grids compared cell by cell share one target grid; regrid the finer product to the coarser one.
- Check that the bbox or polygon lies inside the product coverage (e.g. CHIRPS 50°S–50°N, NLDAS-2 25–53°N).

## Reporting
- Basin source (NLDI or DEM, DEM product and resolution), outlet coordinates, drainage area, and difference from the NWIS value.
- Regridding method and target grid; domain-mean weights; cell counts per domain.
- Methods text comes from the run record of each step.

## Pitfalls
- D8 delineation fails on low-relief coastal plains and in areas with ditches or levees; prefer NLDI basins for gages there and inspect the polygon on a map (`figure.map`).
- Bilinear regridding of precipitation smooths extremes and does not conserve totals.
- Point extraction compares a grid-cell average with a point; nearest-cell values at gauges carry a scale mismatch.
- Longitudes in 0–360 and descending latitude axes break bbox clipping; normalise before `geo.raster.mosaic_clip`.
- Cell-centre masks drop cells that straddle the boundary; `all_touched: true` includes them and biases small basins the other way.
