---
name: geo.basin.morphometry
description: Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios (Geospatial).
---

# Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios

`geo.basin.morphometry` · Geospatial · DEM-based watersheds, hypsometry and morphometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `geometry<static,$s>[]`
- In `streams`: `geometry<static,region>[] (optional)`
- In `dem`: `grid<static,grid>[elevation] (optional)`
- Out `file`: `table<static,$s>[drainage_area,elevation,slope]:attributes`

## Methods

### Horton-Strahler basin morphometry (`geo.morph.horton_strahler`)
From the basin polygon, stream network and DEM, compute area, perimeter, basin length, relief, relief ratio, elongation and circularity ratios, drainage density (stream length over area), and Horton bifurcation and length ratios by Strahler order.
- References: Horton1945 (Horton, R. E. (1945). Erosional development of streams and their drainage basins; hydrophysical approach to quantitative morphology. Geological Society of America Bulletin, 56(3), 275-370.); Strahler1957 (Strahler, A. N. (1957). Quantitative analysis of watershed geomorphology. Transactions, American Geophysical Union, 38(6), 913-920.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `waterquality.yield` (Constituent yields: annual loads per unit drainage area)
- Also accepted by 22 analyses that take any series.
