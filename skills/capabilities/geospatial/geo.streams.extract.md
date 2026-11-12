---
name: geo.streams.extract
description: Stream network from a flow-accumulation threshold (raster and vector) (Geospatial).
---

# Stream network from a flow-accumulation threshold (raster and vector)

`geo.streams.extract` · Geospatial · DEM conditioning and flow routing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[flow_accumulation]`
- In `fdir`: `grid<static,grid>[flow_direction] (optional)`
- Out `path`: `grid<static,grid>[stream_network]:mask`
- Out `lines`: `geometry<static,region>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number |  | Minimum contributing area (cells) to start a channel |

## Methods

### Contributing-area threshold stream extraction (`geo.streams.threshold`)
Mark as channel every cell whose flow accumulation exceeds the threshold; trace channel cells along D8 directions into links and convert them to polylines.
- References: OCallaghanMark1984 (O'Callaghan, J. F., & Mark, D. M. (1984). The extraction of drainage networks from digital elevation data. Computer Vision, Graphics, and Image Processing, 28(3), 323-344.)
- Implementations: `python:whitebox.WhiteboxTools.extract_streams`, `python:whitebox.WhiteboxTools.raster_streams_to_vector`, `python:pysheds.grid.Grid.extract_river_network`, `r:whitebox::wbt_extract_streams`
- Validation sources: published: Comparison of extracted channels with NHDPlus HR flowlines for the same area
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: D8 accumulation of the 3DEP DEM, threshold 200 cells

## Where its data come from and go
- Fed by: `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.flow.accumulation` (Flow accumulation (upslope cells or specific contributing area))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.streams.order` (Stream order of a raster stream network), `geo.terrain.hand` (Height above nearest drainage (HAND)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon), `groundwater.storage_change` (Groundwater storage change from mapped head change and storage coefficient), `transform.domain_mean` (Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)), `geo.zonal_stats` (Zonal statistics of a raster over polygons)
- Also accepted by 29 analyses that take any series.
