---
name: figure.animation
description: Animation of a gridded field over time (flood depth, snow cover, vegetation or water index, land cover across years) (Connectivity).
---

# Animation of a gridded field over time (flood depth, snow cover, vegetation or water index, land cover across years)

`figure.animation` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `grid<!static,*>[$v]`
- In `basemap`: `grid<static,grid>[elevation] (optional)`
- Out `figure`: `figure<*,*>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `mode` | string (values, change, classes) | `"values"` | values; change from the first frame; classes for categorical rasters such as land cover |
| `quantity` | string |  | Unit quantity of the values (water_depth, depth, temperature, ...), shown in the study units |
| `mask_below` | number |  | Values at or below this are not drawn (e.g. 0.05 m depth) |
| `fps` | number | `6` |  |

## Methods

### Raster animation (HydroClaw style) (`figure.animation.matplotlib`)
Read the frames (bands of a GeoTIFF, times of a NetCDF, or several GeoTIFFs on the first frame's grid), fix one colour scale for all frames, draw each frame over an optional hillshade, and write a GIF, an MP4 when ffmpeg is available, a key-frame panel and per-frame statistics. No interpolation between frames.
- Implementations: `python:matplotlib.animation.FuncAnimation`
- Runs: through `hydro-animate-raster` (no separate library entry)

Skills that run this capability: `hydro-animate-raster`.

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 23 analyses that take any series.
