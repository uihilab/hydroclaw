---
name: rs.cloud_mask
description: Mask clouds, cloud shadow, snow and fill from quality bands (Geospatial).
---

# Mask clouds, cloud shadow, snow and fill from quality bands

`rs.cloud_mask` · Geospatial · Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[surface_reflectance]:flagged`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `mask` | string[] | `["cloud","shadow","cirrus","fill"]` |  |
| `dilate_px` | integer | `0` |  |

## Methods

### Landsat Collection 2 QA_PIXEL bit mask (CFMask) (`geo.cloud.landsat_qa`)
Use when: Landsat Collection 2 (CFMask bits).

Decode the QA_PIXEL bits (fill, dilated cloud, cirrus, cloud, cloud shadow, snow) produced by CFMask and set reflectance to missing where any requested condition is set.
- References: ZhuWoodcock2012 (Zhu, Z., & Woodcock, C. E. (2012). Object-based cloud and cloud shadow detection in Landsat imagery. Remote Sensing of Environment, 118, 83-94.); Crawford2023 (Crawford, C. J., Roy, D. P., Arab, S., Barnes, C., Vermote, E., Hulley, G., et al. (2023). The 50-year Landsat collection 2 archive. Science of Remote Sensing, 8, 100103.)
- Implementations: `r:rsi::landsat_mask_function`, `python:xarray.DataArray.where`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Sentinel-2 scene classification (SCL) mask (`geo.cloud.s2_scl`)
Use when: Sentinel-2 L2A (Sen2Cor classes).

Set reflectance to missing where the Sen2Cor scene classification is no data, saturated, cloud shadow, cloud (medium or high probability), thin cirrus or snow, as requested.
- References: MainKnorn2017 (Main-Knorn, M., Pflug, B., Louis, J., Debaecker, V., Mueller-Wilm, U., & Gascon, F. (2017). Sen2Cor for Sentinel-2. Proceedings of SPIE 10427, Image and Signal Processing for Remote Sensing XXIII, 1042704.)
- Implementations: `python:xarray.DataArray.where`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `rs.index.ndvi` (Normalized difference vegetation index), `rs.index.ndwi` (Normalized difference water index (McFeeters)), `rs.index.mndwi` (Modified normalized difference water index (Xu)), `rs.index.ndsi` (Normalized difference snow index), `rs.index.spectral` (Any named spectral index (EVI, SAVI, NBR, AWEI, ...))
- Also accepted by 32 analyses that take any series.
