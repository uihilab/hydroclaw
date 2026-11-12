---
name: rs.snow.cover_fraction
description: Fractional snow-covered area from NDSI (Geospatial).
---

# Fractional snow-covered area from NDSI

`rs.snow.cover_fraction` · Geospatial · Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[ndsi]`
- Out `path`: `grid<$t,grid>[snow_cover_fraction]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `ndsi_threshold` | number | `0.4` |  |

## Methods

### Fractional snow cover from NDSI (Salomonson and Appel) (`geo.fsc.salomonson_appel`)
Use when: Fractional snow cover from NDSI.

Compute fractional snow cover as -0.01 + 1.45 NDSI, clipped to 0-1 (the MODIS Collection 5 FSC relation).
- References: SalomonsonAppel2004 (Salomonson, V. V., & Appel, I. (2004). Estimating fractional snow cover from MODIS using the normalized difference snow index. Remote Sensing of Environment, 89(3), 351-360.)
- Implementations: `python:xarray.DataArray.clip`
- Validation sources: published: Salomonson and Appel (2004) regression against Landsat-derived snow fraction
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Binary snow map by NDSI threshold (`geo.fsc.binary_ndsi`)
Use when: Snow or no snow at NDSI 0.4.

Classify pixels with NDSI at or above the threshold (0.4 in the original MODIS algorithm) as snow-covered (1) and others as snow-free (0).
- References: Hall1995 (Hall, D. K., Riggs, G. A., & Salomonson, V. V. (1995). Development of methods for mapping global snow cover using moderate resolution imaging spectroradiometer data. Remote Sensing of Environment, 54(2), 127-140.); HallRiggs2007 (Hall, D. K., & Riggs, G. A. (2007). Accuracy assessment of the MODIS snow products. Hydrological Processes, 21(12), 1534-1547.)
- Implementations: `python:xarray.where`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Snow threshold and how it was chosen.

## Pitfalls
- NDSI and MNDWI use the same bands, so water bodies look like snow; mask water before snow mapping.

## Where its data come from and go
- Fed by: dataset `modis-mod10a1-snow`, `rs.index.ndsi` (Normalized difference snow index)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 32 analyses that take any series.
