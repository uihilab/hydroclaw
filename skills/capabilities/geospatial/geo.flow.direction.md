---
name: geo.flow.direction
description: Flow direction grid from a conditioned DEM (Geospatial).
---

# Flow direction grid from a conditioned DEM

`geo.flow.direction` · Geospatial · DEM conditioning and flow routing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- Out `path`: `grid<static,grid>[flow_direction]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `esri_pointer` | boolean | `false` |  |

## Methods

### D8 single-flow direction (`geo.fdir.d8`)
Use when: For basin delineation.

Assign each cell to the one of its eight neighbours with the steepest downward slope (elevation drop over distance, diagonal distance sqrt 2); flats are resolved beforehand.
- References: OCallaghanMark1984 (O'Callaghan, J. F., & Mark, D. M. (1984). The extraction of drainage networks from digital elevation data. Computer Vision, Graphics, and Image Processing, 28(3), 323-344.)
- Implementations: `python:pysheds.grid.Grid.flowdir`, `python:whitebox.WhiteboxTools.d8_pointer`, `r:terra::flowDir`, `r:whitebox::wbt_d8_pointer`
- Validation sources: cross_implementation: pysheds versus WhiteboxTools D8 pointers (after mapping direction codes)
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM, Goose Creek VA

### D-infinity flow direction (`geo.fdir.dinf`)
Use when: For flow dispersion on hillslopes.

Fit planes to the eight triangular facets around each cell and take the steepest downslope facet direction as a continuous angle; flow is later split between the two neighbours bracketing that angle.
- References: Tarboton1997 (Tarboton, D. G. (1997). A new method for the determination of flow directions and upslope areas in grid digital elevation models. Water Resources Research, 33(2), 309-319.)
- Implementations: `python:pysheds.grid.Grid.flowdir`, `python:whitebox.WhiteboxTools.d_inf_pointer`
- Validation sources: cross_implementation: pysheds versus WhiteboxTools D-infinity angles
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM, Goose Creek VA

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.flow.accumulation` (Flow accumulation (upslope cells or specific contributing area)), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.streams.order` (Stream order of a raster stream network), `geo.terrain.hand` (Height above nearest drainage (HAND)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid)
- Also accepted by 32 analyses that take any series.
