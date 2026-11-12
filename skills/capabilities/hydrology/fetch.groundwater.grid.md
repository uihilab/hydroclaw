---
name: fetch.groundwater.grid
description: Gridded water-storage products over HTTP (GRACE mascons) (Land hydrology).
---

# Gridded water-storage products over HTTP (GRACE mascons)

`fetch.groundwater.grid` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<monthly,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `product` | string (csr_mascon) | `"csr_mascon"` |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### CSR GRACE/GRACE-FO RL06.3 mascons (`fetch.csr_mascon`)
Download the CSR mascon file with all corrections, subset it to the box and period, and write liquid-water-equivalent thickness anomalies (cm) as NetCDF.
- References: Save2016 (Save, H., Bettadpur, S., & Tapley, B. D. (2016). High-resolution CSR GRACE RL05 mascons. Journal of Geophysical Research: Solid Earth, 121(10), 7547–7569.)
- Implementations: `python:xarray.open_dataset`
- Runs: through `hydro-fetch-groundwater` (no separate library entry)

Skills that run this capability: `hydro-fetch-groundwater`.

## Datasets

### CSR GRACE/GRACE-FO RL06.3 mascons (terrestrial water storage anomalies) (`grace-csr-mascon-rl0603`)
Center for Space Research, University of Texas at Austin. global land and ocean, 2002 to present, with the 2017-2018 gap, 0.25 degree grid of 1 degree equal-area mascons, monthly. Cite Save2016.
- Mascons are coarse (hundreds of km) and give storage anomalies relative to the product's baseline period; they do not resolve single wells, so compare them with well trends only at aquifer scale.
