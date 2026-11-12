---
name: rs.index.mndwi
description: Modified normalized difference water index (Xu) (Geospatial).
---

# Modified normalized difference water index (Xu)

`rs.index.mndwi` · Geospatial · Spectral indices from surface reflectance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[mndwi]:index`

## Methods

### MNDWI = (Green - SWIR1) / (Green + SWIR1) (`geo.index.mndwi`)
Compute (Green - SWIR1) / (Green + SWIR1) from surface reflectance, resampling SWIR1 to the green band's grid when resolutions differ; suppresses built-up noise relative to NDWI.
- References: Xu2006 (Xu, H. (2006). Modification of normalised difference water index (NDWI) to enhance open water features in remotely sensed imagery. International Journal of Remote Sensing, 27(14), 3025-3033.); Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: cross_implementation: spyndex versus rsi
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`, `rs.cloud_mask` (Mask clouds, cloud shadow, snow and fill from quality bands)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 33 analyses that take any series.
