---
name: rs.index.ndwi
description: Normalized difference water index (McFeeters) (Geospatial).
---

# Normalized difference water index (McFeeters)

`rs.index.ndwi` · Geospatial · Spectral indices from surface reflectance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[ndwi]:index`

## Methods

### NDWI = (Green - NIR) / (Green + NIR) (`geo.index.ndwi`)
Compute (Green - NIR) / (Green + NIR) from surface reflectance; open water is positive.
- References: McFeeters1996 (McFeeters, S. K. (1996). The use of the Normalized Difference Water Index (NDWI) in the delineation of open water features. International Journal of Remote Sensing, 17(7), 1425-1432.); Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: cross_implementation: spyndex versus rsi
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`, `rs.cloud_mask` (Mask clouds, cloud shadow, snow and fill from quality bands)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 33 analyses that take any series.
