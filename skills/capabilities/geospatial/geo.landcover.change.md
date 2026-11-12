---
name: geo.landcover.change
description: Land-cover transition matrix between two dates (Geospatial).
---

# Land-cover transition matrix between two dates

`geo.landcover.change` · Geospatial · Land-cover summaries and change. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[land_cover]`
- In `other`: `grid<static,grid>[land_cover]`
- In `zones`: `geometry<static,region>[] (optional)`
- Out `file`: `table<static,region>[land_cover]:counts`

## Methods

### Cross-tabulation transition matrix (`geo.lcc.transition_matrix`)
Cross-tabulate class codes of the two co-registered maps cell by cell to get the transition matrix; report gross gains, losses, persistence and net change per class.
- References: Pontius2004 (Pontius, R. G., Jr., Shusas, E., & McEachern, M. (2004). Detecting important categorical land changes while accounting for persistence. Agriculture, Ecosystems & Environment, 101(2-3), 251-268.)
- Implementations: `r:terra::crosstab`, `python:pandas.crosstab`
- Validation sources: cross_implementation: terra::crosstab versus pandas.crosstab
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nlcd-landcover`, dataset `esa-worldcover`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 21 analyses that take any series.
