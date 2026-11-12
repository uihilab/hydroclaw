---
name: rs.gapfill.cloud
description: Fill cloud gaps in a daily raster series (temporal and combined-sensor filters) (Geospatial).
---

# Fill cloud gaps in a daily raster series (temporal and combined-sensor filters)

`rs.gapfill.cloud` · Geospatial · Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<daily,grid>[$v]`
- In `other`: `grid<daily,grid>[$v] (optional)`
- Out `path`: `grid<daily,grid>[$v]:filled`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_gap_days` | integer | `2` |  |

## Methods

### Terra-Aqua combination and adjacent-day temporal filter (`geo.gapfill.temporal`)
Use when: Daily MODIS snow: Terra and Aqua, then adjacent days.

Fill cloudy pixels of one sensor with the other sensor's same-day observation, then with the nearest clear observation within the maximum number of days before or after.
- References: Parajka2008 (Parajka, J., & Bloeschl, G. (2008). Spatio-temporal combination of MODIS images - potential for snow cover mapping. Water Resources Research, 44(3), W03406.); Gafurov2009 (Gafurov, A., & Bardossy, A. (2009). Cloud removal methodology from MODIS snow cover product. Hydrology and Earth System Sciences, 13(7), 1361-1373.)
- Implementations: `python:xarray.DataArray.combine_first`, `python:xarray.DataArray.interpolate_na`
- Validation sources: published: Accuracy of filtered MODIS snow maps against station snow depth in Parajka and Bloeschl (2008)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Spatial and snow-line filters (Gafurov and Bardossy) (`geo.gapfill.spatial_snowline`)
After temporal filtering, classify remaining cloudy pixels from their cloud-free neighbours and from the regional snow-line elevation (pixels above the snow line are snow, below the land line are land).
- References: Gafurov2009 (Gafurov, A., & Bardossy, A. (2009). Cloud removal methodology from MODIS snow cover product. Hydrology and Earth System Sciences, 13(7), 1361-1373.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
