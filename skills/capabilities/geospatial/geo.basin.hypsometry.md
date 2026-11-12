---
name: geo.basin.hypsometry
description: Hypsometric curve and integral of areas (Geospatial).
---

# Hypsometric curve and integral of areas

`geo.basin.hypsometry` · Geospatial · DEM-based watersheds, hypsometry and morphometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- In `zones`: `geometry<static,$s>[]`
- Out `file`: `table<static,$s>[elevation]:quantiles`

## Methods

### Hypsometric curve and integral (`geo.hypsometry.strahler`)
Within each polygon, compute the cumulative fraction of area above each relative elevation (h/H against a/A); the hypsometric integral is the area under that curve, approximated by (mean - min) / (max - min).
- References: Strahler1952 (Strahler, A. N. (1952). Hypsometric (area-altitude) analysis of erosional topography. Geological Society of America Bulletin, 63(11), 1117-1142.)
- Implementations: `python:whitebox.WhiteboxTools.hypsometric_analysis`, `r:whitebox::wbt_hypsometric_analysis`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)), `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 21 analyses that take any series.
