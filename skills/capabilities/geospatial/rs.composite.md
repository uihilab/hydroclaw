---
name: rs.composite
description: Temporal composite of a raster time series (median, maximum value, mean, geometric median) (Geospatial).
---

# Temporal composite of a raster time series (median, maximum value, mean, geometric median)

`rs.composite` · Geospatial · Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<!static,grid>[$v]`
- Out `path`: `grid<{period},grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `period` | string (monthly, seasonal, annual, static) | `"monthly"` |  |
| `stat` | string (median, max, mean, geomedian) | `"median"` |  |

## Methods

### Per-pixel median composite (`geo.composite.median`)
Use when: Reflectance composites.

Group observations into the target periods and take the per-pixel, per-band median of the cloud-masked values.
- Implementations: `python:xarray.DataArray.resample`, `r:terra::tapp`
- Validation sources: cross_implementation: xarray resample versus terra::tapp
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Maximum-value composite (`geo.composite.max_value`)
Use when: NDVI composites that suppress residual cloud.

Within each period, keep for each pixel the observation with the highest index value (e.g. NDVI), which suppresses residual cloud and atmospheric effects.
- References: Holben1986 (Holben, B. N. (1986). Characteristics of maximum-value composite images from temporal AVHRR data. International Journal of Remote Sensing, 7(11), 1417-1434.)
- Implementations: `python:xarray.DataArray.resample`, `r:terra::tapp`
- Validation sources: published: MODIS MOD13Q1 16-day composited NDVI
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Geometric-median (geomedian) composite (`geo.composite.geomedian`)
For each pixel and period, compute the multivariate geometric median of all band vectors, which keeps band relationships consistent and is robust to outliers.
- References: Roberts2017 (Roberts, D., Mueller, N., & McIntyre, A. (2017). High-dimensional pixel composites from Earth observation time series. IEEE Transactions on Geoscience and Remote Sensing, 55(11), 6254-6264.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Composite period and statistic.
