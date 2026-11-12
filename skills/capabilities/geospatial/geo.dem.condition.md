---
name: geo.dem.condition
description: Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution) (Geospatial).
---

# Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)

`geo.dem.condition` · Geospatial · DEM conditioning and flow routing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- Out `path`: `grid<static,grid>[elevation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `fix_flats` | boolean | `true` |  |
| `max_breach_dist` | integer |  | Cells, for least-cost breaching |

## Methods

### Priority-flood depression filling (`geo.dem.fill_priority_flood`)
Use when: Default DEM conditioning: fill depressions unless roads or culverts dam flow.

Seed a priority queue with edge cells; repeatedly pop the lowest cell and raise each unvisited neighbour to at least its elevation (optionally plus a small epsilon so flats drain), so that every cell has a monotone path to the edge.
- References: Barnes2014 (Barnes, R., Lehman, C., & Mulla, D. (2014). Priority-flood: An optimal depression-filling and watershed-labeling algorithm for digital elevation models. Computers & Geosciences, 62, 117-127.)
- Implementations: `python:richdem.FillDepressions`, `python:pysheds.grid.Grid.fill_depressions`, `python:whitebox.WhiteboxTools.fill_depressions`, `r:whitebox::wbt_fill_depressions`
- Validation sources: cross_implementation: richdem versus pysheds versus WhiteboxTools filled DEMs on a 3DEP tile
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: USGS 3DEP 30 m DEM, Goose Creek VA (-77.75,39.00,-77.65,39.08)

### Wang and Liu spill-elevation depression filling (`geo.dem.fill_wang_liu`)
Process cells in order of spill elevation from the DEM edge inward with a priority queue, raising each depression cell to its spill elevation.
- References: WangLiu2006 (Wang, L., & Liu, H. (2006). An efficient method for identifying and filling surface depressions in digital elevation models for hydrologic analysis and modelling. International Journal of Geographical Information Science, 20(2), 193-213.)
- Implementations: `python:whitebox.WhiteboxTools.fill_depressions_wang_and_liu`, `r:whitebox::wbt_fill_depressions_wang_and_liu`
- Validation sources: cross_implementation: Wang-Liu versus priority-flood filled surfaces (identical without epsilon)
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: USGS 3DEP 30 m DEM, Goose Creek VA (-77.75,39.00,-77.65,39.08)

### Least-cost depression breaching (`geo.dem.breach_least_cost`)
Use when: Where roads or culverts dam flow in the DEM.

For each depression, carve a least-cost channel (cost from elevation lowering) to a lower cell within a maximum distance; depressions that cannot be breached within the limits are filled.
- References: Lindsay2016breach (Lindsay, J. B. (2016). Efficient hybrid breaching-filling sink removal methods for flow path enforcement in digital elevation models. Hydrological Processes, 30(6), 846-857.)
- Implementations: `python:whitebox.WhiteboxTools.breach_depressions_least_cost`, `r:whitebox::wbt_breach_depressions_least_cost`
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: USGS 3DEP 30 m DEM, Goose Creek VA (-77.75,39.00,-77.65,39.08)

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.flow.direction` (Flow direction grid from a conditioned DEM), `geo.flow.accumulation` (Flow accumulation (upslope cells or specific contributing area)), `geo.terrain.hand` (Height above nearest drainage (HAND)), `geo.terrain.slope` (Slope and aspect from a DEM), `geo.terrain.curvature` (Terrain curvature (total, profile and plan)), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `flood.inundation.simulation` (Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall), `figure.animation` (Animation of a gridded field over time (flood depth, snow cover, vegetation or water index, land cover across years))
- Also accepted by 32 analyses that take any series.
