---
name: geo.streams.order
description: Stream order of a raster stream network (Geospatial).
---

# Stream order of a raster stream network

`geo.streams.order` · Geospatial · DEM conditioning and flow routing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[stream_network]:mask`
- In `fdir`: `grid<static,grid>[flow_direction]`
- Out `path`: `grid<static,grid>[stream_order]`

## Methods

### Strahler stream order (`geo.order.strahler`)
Assign order 1 to headwater links; where two links of equal order join, the downstream link takes order plus one, otherwise the higher order continues.
- References: Strahler1957 (Strahler, A. N. (1957). Quantitative analysis of watershed geomorphology. Transactions, American Geophysical Union, 38(6), 913-920.)
- Implementations: `python:whitebox.WhiteboxTools.strahler_stream_order`, `python:pysheds.grid.Grid.stream_order`, `r:whitebox::wbt_strahler_stream_order`
- Validation sources: cross_implementation: WhiteboxTools versus pysheds Strahler order
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: 3DEP-derived streams and D8 pointer; Strahler order up to 6

### Shreve stream magnitude (`geo.order.shreve`)
Assign magnitude 1 to headwater links; downstream links take the sum of the magnitudes of the links joining.
- References: Shreve1966 (Shreve, R. L. (1966). Statistical law of stream numbers. The Journal of Geology, 74(1), 17-37.)
- Implementations: `python:whitebox.WhiteboxTools.shreve_stream_magnitude`, `r:whitebox::wbt_shreve_stream_magnitude`
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: 3DEP-derived streams and D8 pointer; Strahler order up to 6

## Where its data come from and go
- Fed by: `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 32 analyses that take any series.
