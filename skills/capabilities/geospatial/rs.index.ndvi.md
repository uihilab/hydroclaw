---
name: rs.index.ndvi
description: Normalized difference vegetation index (Geospatial).
---

# Normalized difference vegetation index

`rs.index.ndvi` · Geospatial · Spectral indices from surface reflectance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[ndvi]:index`

## Methods

### NDVI = (NIR - Red) / (NIR + Red) (`geo.index.ndvi`)
Compute (NIR - Red) / (NIR + Red) from surface reflectance, with reflectance scale and offset applied first and invalid pixels left missing.
- References: Rouse1974 (Rouse, J. W., Haas, R. H., Schell, J. A., & Deering, D. W. (1974). Monitoring vegetation systems in the Great Plains with ERTS. Third Earth Resources Technology Satellite-1 Symposium, NASA SP-351, 309-317.); Tucker1979 (Tucker, C. J. (1979). Red and photographic infrared linear combinations for monitoring vegetation. Remote Sensing of Environment, 8(2), 127-150.); Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: cross_implementation: spyndex versus rsi (both use the Awesome Spectral Indices formulas); MODIS MOD13Q1 NDVI as a published product
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`, `rs.cloud_mask` (Mask clouds, cloud shadow, snow and fill from quality bands)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 33 analyses that take any series.
