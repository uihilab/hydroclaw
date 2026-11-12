---
name: fetch.earthdata.grid
description: Gridded product from NASA Earthdata (GRACE mascons, GLDAS) (Land hydrology).
---

# Gridded product from NASA Earthdata (GRACE mascons, GLDAS)

`fetch.earthdata.grid` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<monthly,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `short_name` | string |  |  |
| `version` | string |  |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### NASA Earthdata search and download (`fetch.earthaccess`)
Authenticate with an existing Earthdata login, search granules by short name, version, bounding box and dates, download them and subset to the bounding box.
- Implementations: `python:earthaccess.search_data`, `python:earthaccess.download`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### GRACE/GRACE-FO JPL mascon terrestrial water storage anomalies (RL06.3, CRI) (`grace-jpl-mascon-rl063`)
NASA JPL (PO.DAAC). Global land, 0.5° grid (3° equal-area mascons), 2002-04–present (gap 2017-07 to 2018-05), monthly. Access needs credentials (earthdata). Cite Watkins2015, Wiese2016.
- Mascons are coarse (hundreds of km) and give storage anomalies relative to the product's baseline period; they do not resolve single wells, so compare them with well trends only at aquifer scale.

### GLDAS-2.1 Noah land-surface model monthly storages and fluxes (`gldas-noah-monthly`)
NASA GES DISC. Global land, 0.25°, 2000–present, monthly. Access needs credentials (earthdata). Cite Rodell2004.
