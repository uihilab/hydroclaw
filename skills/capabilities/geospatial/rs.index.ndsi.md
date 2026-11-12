---
name: rs.index.ndsi
description: Normalized difference snow index (Geospatial).
---

# Normalized difference snow index

`rs.index.ndsi` · Geospatial · Spectral indices from surface reflectance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[ndsi]:index`

## Methods

### NDSI = (Green - SWIR1) / (Green + SWIR1) (`geo.index.ndsi`)
Compute (Green - SWIR1) / (Green + SWIR1) from surface reflectance; snow is bright in green and dark in SWIR.
- References: Hall1995 (Hall, D. K., Riggs, G. A., & Salomonson, V. V. (1995). Development of methods for mapping global snow cover using moderate resolution imaging spectroradiometer data. Remote Sensing of Environment, 54(2), 127-140.); Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: cross_implementation: spyndex versus rsi
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`, `rs.cloud_mask` (Mask clouds, cloud shadow, snow and fill from quality bands)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `rs.snow.cover_fraction` (Fractional snow-covered area from NDSI)
- Also accepted by 33 analyses that take any series.
