---
name: rs.index.spectral
description: Any named spectral index (EVI, SAVI, NBR, AWEI, ...) (Geospatial).
---

# Any named spectral index (EVI, SAVI, NBR, AWEI, ...)

`rs.index.spectral` · Geospatial · Spectral indices from surface reflectance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[surface_reflectance]`
- Out `path`: `grid<$t,grid>[spectral_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `index` | string |  | Index name in the Awesome Spectral Indices catalogue, e.g. EVI, NBR, AWEInsh |

## Methods

### Awesome Spectral Indices catalogue formula (`geo.index.asi`)
Use when: Any other catalogue index, e.g. EVI, SAVI, NBR.

Look up the index formula and required bands and constants in the Awesome Spectral Indices catalogue and evaluate it on the surface-reflectance bands.
- References: Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: package_tests: spyndex test suite
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Automated water extraction index (AWEInsh, AWEIsh) (`geo.index.awei`)
Use when: Water with shadows (AWEIsh).

Compute AWEInsh = 4 (Green - SWIR1) - (0.25 NIR + 2.75 SWIR2), or the shadow variant AWEIsh, from surface reflectance.
- References: Feyisa2014 (Feyisa, G. L., Meilby, H., Fensholt, R., & Proud, S. R. (2014). Automated Water Extraction Index: A new technique for surface water mapping using Landsat imagery. Remote Sensing of Environment, 140, 23-35.); Montero2023 (Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Sochting, M., & Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. Scientific Data, 10, 197.)
- Implementations: `python:spyndex.computeIndex`, `r:rsi::calculate_indices`
- Validation sources: cross_implementation: spyndex versus rsi
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `landsat-c2-l2`, dataset `sentinel-2-l2a`, `rs.cloud_mask` (Mask clouds, cloud shadow, snow and fill from quality bands)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 33 analyses that take any series.
