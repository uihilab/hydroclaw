---
name: geo.terrain.hand
description: Height above nearest drainage (HAND) (Geospatial).
---

# Height above nearest drainage (HAND)

`geo.terrain.hand` · Geospatial · Terrain attributes (HAND, slope, curvature, wetness index). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- In `streams`: `grid<static,grid>[stream_network]:mask`
- In `fdir`: `grid<static,grid>[flow_direction] (optional)`
- Out `path`: `grid<static,grid>[hand]`

## Methods

### HAND along D8 flow paths (`geo.hand.flowpath`)
Follow each cell's D8 flow path downslope to the first stream cell and subtract that stream cell's elevation from the cell's elevation.
- References: Renno2008 (Renno, C. D., Nobre, A. D., Cuartas, L. A., Soares, J. V., Hodnett, M. G., Tomasella, J., & Waterloo, M. J. (2008). HAND, a new terrain descriptor using SRTM-DEM: Mapping terra-firme rainforest environments in Amazonia. Remote Sensing of Environment, 112(9), 3469-3481.); Nobre2011 (Nobre, A. D., Cuartas, L. A., Hodnett, M., Renno, C. D., Rodrigues, G., Silveira, A., Waterloo, M., & Saleska, S. (2011). Height Above the Nearest Drainage - a hydrologically relevant new terrain model. Journal of Hydrology, 404(1-2), 13-29.)
- Implementations: `python:pysheds.grid.Grid.compute_hand`, `python:whitebox.WhiteboxTools.elevation_above_stream`, `r:whitebox::wbt_elevation_above_stream`
- Validation sources: cross_implementation: pysheds compute_hand versus WhiteboxTools ElevationAboveStream
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: filled 3DEP DEM and derived streams; HAND up to 112 m

## Checks
- Use the stream network from `geo.streams.extract` and record its threshold.

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)), `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 32 analyses that take any series.
