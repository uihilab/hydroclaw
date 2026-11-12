---
name: geo.basin.delineate.dem
description: Watershed polygons upstream of pour points from a flow-direction grid (Geospatial).
---

# Watershed polygons upstream of pour points from a flow-direction grid

`geo.basin.delineate.dem` · Geospatial · DEM-based watersheds, hypsometry and morphometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[flow_direction]`
- In `outlets`: `geometry<static,stations>[] (optional)`
- In `streams`: `grid<static,grid>[stream_network]:mask (optional)`
- Out `file`: `geometry<static,basin>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `outlet` | number[] |  | [lon, lat] of a single pour point when no outlets geometry is connected |
| `snap_distance` | number |  | Maximum snapping distance of outlets to the stream network (map units) |

## Methods

### D8 watershed from snapped pour points (`geo.watershed.d8`)
Snap each outlet to the cell of highest flow accumulation (or nearest stream cell) within the snapping distance; label all cells whose D8 path drains to it; polygonize the labelled cells.
- References: Jenson1991 (Jenson, S. K. (1991). Applications of hydrologic information automatically extracted from digital elevation models. Hydrological Processes, 5(1), 31-44.); OCallaghanMark1984 (O'Callaghan, J. F., & Mark, D. M. (1984). The extraction of drainage networks from digital elevation data. Computer Vision, Graphics, and Image Processing, 28(3), 323-344.)
- Implementations: `python:pysheds.grid.Grid.catchment`, `python:whitebox.WhiteboxTools.watershed`, `python:whitebox.WhiteboxTools.jenson_snap_pour_points`, `r:terra::watershed`
- Validation sources: published: USGS NLDI basin boundaries and reported drainage areas for gaged outlets (geo.basin.delineate)
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: D8 pointer of the 3DEP DEM, outlet at the cell of maximum accumulation

## Checks
- `snap_distance` is in map units: delineate on a DEM in a projected CRS in metres, not degrees.

## Reporting
- DEM product and resolution, outlet coordinates, and drainage area.

## Pitfalls
- D8 delineation fails on low-relief coastal plains and in areas with ditches or levees; for gages there prefer NLDI basins (`geo.basin.delineate`) and inspect the polygon on a map (`figure.map`).

## Where its data come from and go
- Fed by: dataset `study-scope`, `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon)
- Also accepted by 20 analyses that take any series.
