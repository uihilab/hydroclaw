---
name: geo.flow.accumulation
description: Flow accumulation (upslope cells or specific contributing area) (Geospatial).
---

# Flow accumulation (upslope cells or specific contributing area)

`geo.flow.accumulation` · Geospatial · DEM conditioning and flow routing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- In `fdir`: `grid<static,grid>[flow_direction] (optional)`
- Out `path`: `grid<static,grid>[flow_accumulation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `out_type` | string (cells, catchment_area, specific_contributing_area) | `"cells"` |  |

## Methods

### D8 flow accumulation (`geo.facc.d8`)
Route each cell's area to its single D8 downslope neighbour in topological order and count (or sum the area of) all upslope cells.
- References: OCallaghanMark1984 (O'Callaghan, J. F., & Mark, D. M. (1984). The extraction of drainage networks from digital elevation data. Computer Vision, Graphics, and Image Processing, 28(3), 323-344.)
- Implementations: `python:pysheds.grid.Grid.accumulation`, `python:whitebox.WhiteboxTools.d8_flow_accumulation`, `python:richdem.FlowAccumulation`, `r:terra::flowAccumulation`
- Validation sources: cross_implementation: pysheds versus WhiteboxTools versus richdem D8 accumulation
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM, Goose Creek VA

### D-infinity flow accumulation (`geo.facc.dinf`)
Split each cell's accumulated area between the two downslope neighbours bracketing its D-infinity angle in proportion to angular proximity and accumulate in topological order.
- References: Tarboton1997 (Tarboton, D. G. (1997). A new method for the determination of flow directions and upslope areas in grid digital elevation models. Water Resources Research, 33(2), 309-319.)
- Implementations: `python:whitebox.WhiteboxTools.d_inf_flow_accumulation`, `python:richdem.FlowAccumulation`, `r:whitebox::wbt_d_inf_flow_accumulation`
- Validation sources: cross_implementation: WhiteboxTools versus richdem D-infinity accumulation
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM, Goose Creek VA

### Multiple-flow-direction (FD8) accumulation (`geo.facc.mfd`)
Distribute each cell's accumulated area to all downslope neighbours in proportion to slope raised to an exponent (Freeman: 1.1; Quinn: slope times contour length) and accumulate in topological order.
- References: Freeman1991 (Freeman, T. G. (1991). Calculating catchment area with divergent flow based on a regular grid. Computers & Geosciences, 17(3), 413-422.); Quinn1991 (Quinn, P., Beven, K., Chevallier, P., & Planchon, O. (1991). The prediction of hillslope flow paths for distributed hydrological modelling using digital terrain models. Hydrological Processes, 5(1), 59-79.)
- Implementations: `python:whitebox.WhiteboxTools.fd8_flow_accumulation`, `python:richdem.FlowAccumulation`, `r:whitebox::wbt_fd8_flow_accumulation`
- Validation sources: cross_implementation: WhiteboxTools FD8 versus richdem Freeman accumulation
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM, Goose Creek VA

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)), `geo.flow.direction` (Flow direction grid from a conditioned DEM)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.terrain.twi` (Topographic wetness index)
- Also accepted by 32 analyses that take any series.
