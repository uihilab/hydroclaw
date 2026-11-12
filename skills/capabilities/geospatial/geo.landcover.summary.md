---
name: geo.landcover.summary
description: Land-cover class fractions within polygons (Geospatial).
---

# Land-cover class fractions within polygons

`geo.landcover.summary` · Geospatial · Land-cover summaries and change. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[land_cover]`
- In `zones`: `geometry<static,$s>[]`
- Out `file`: `table<static,$s>[land_cover_fraction]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `groups` | object |  | Optional mapping of classes to groups (e.g. NLCD 21-24 to 'developed') |

## Methods

### Class fractions by exact cell-coverage weighting (`geo.lc.fraction_exact`)
Use when: Polygons with partial cells at basin edges.

For each polygon, weight every cell by the fraction of its area inside the polygon and sum the weights per land-cover class; divide by the total to obtain class fractions.
- Implementations: `r:exactextractr::exact_extract`, `python:rasterstats.zonal_stats`
- Validation sources: cross_implementation: exactextractr (fractional cells) versus rasterstats (cell centres)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### NLCD class and category percentages (`geo.lc.cover_statistics`)
Use when: NLCD class and category shares.

Count NLCD cells per class within the area and report class and NLCD category (water, developed, forest, ...) percentages.
- References: Homer2020 (Homer, C., Dewitz, J., Jin, S., Xian, G., Costello, C., Danielson, P., Gass, L., Funk, M., Wickham, J., Stehman, S., Auch, R., & Riitters, K. (2020). Conterminous United States land cover change patterns 2001-2016 from the 2016 National Land Cover Database. ISPRS Journal of Photogrammetry and Remote Sensing, 162, 184-199.); Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.)
- Implementations: `python:pygeohydro.cover_statistics`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Product and year, class grouping and fractions per polygon.

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nlcd-landcover`, dataset `esa-worldcover`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 22 analyses that take any series.
