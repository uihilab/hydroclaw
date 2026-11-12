---
name: rs.water.extent
description: Surface-water mask from a water index (Geospatial).
---

# Surface-water mask from a water index

`rs.water.extent` · Geospatial · Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]:index`
- Out `path`: `grid<$t,grid>[surface_water_extent]:mask`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number | `0` |  |

## Methods

### Fixed water-index threshold (`geo.water.fixed_threshold`)
Use when: Default threshold of 0 for NDWI and MNDWI.

Classify pixels with water index above the threshold (0 for NDWI and MNDWI) as water; cloud-masked pixels stay missing.
- References: McFeeters1996 (McFeeters, S. K. (1996). The use of the Normalized Difference Water Index (NDWI) in the delineation of open water features. International Journal of Remote Sensing, 17(7), 1425-1432.); Xu2006 (Xu, H. (2006). Modification of normalised difference water index (NDWI) to enhance open water features in remotely sensed imagery. International Journal of Remote Sensing, 27(14), 3025-3033.)
- Implementations: `python:xarray.where`
- Validation sources: published: JRC Global Surface Water monthly water classification for the same scenes
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Otsu adaptive threshold on a water index (`geo.water.otsu`)
Use when: Per scene, when the index histogram is bimodal.

Choose the threshold that maximizes the between-class variance of the water-index histogram (computed per scene, optionally on a buffer around expected water edges) and classify pixels above it as water.
- References: Otsu1979 (Otsu, N. (1979). A threshold selection method from gray-level histograms. IEEE Transactions on Systems, Man, and Cybernetics, 9(1), 62-66.); Donchyts2016 (Donchyts, G., Schellekens, J., Winsemius, H., Eisemann, E., & van de Giesen, N. (2016). A 30 m resolution surface water mask including estimation of positional and thematic differences using Landsat 8, SRTM and OpenStreetMap: A case study in the Murray-Darling Basin, Australia. Remote Sensing, 8(5), 386.)
- Implementations: `python:skimage.filters.threshold_otsu`
- Validation sources: published: JRC Global Surface Water classification
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Dynamic Surface Water Extent (DSWE) decision rules (`geo.water.dswe`)
Apply the DSWE threshold tests on MNDWI, MBSRV, MBSRN, AWEsh and reflectance bands, combine the test outcomes into a code, and map codes to open water, moderate- and partial-confidence water and not water.
- References: Jones2019dswe (Jones, J. W. (2019). Improved automated detection of subpixel-scale inundation - Revised Dynamic Surface Water Extent (DSWE) partial surface water tests. Remote Sensing, 11(4), 374.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Water threshold and how it was chosen.

## Pitfalls
- A fixed water threshold fails over turbid water, shadows and snow; inspect the mask on a map (`figure.map`).
