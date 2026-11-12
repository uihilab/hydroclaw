---
name: fetch.ocean_opendap
description: Gridded ocean products over OPeNDAP/THREDDS (WOA, OISST, ERSST) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Gridded ocean products over OPeNDAP/THREDDS (WOA, OISST, ERSST)

`fetch.ocean_opendap` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `url` | string |  |  |
| `variable` | string |  |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### OPeNDAP subset with xarray (`fetch.opendap.xarray`)
Open the remote dataset lazily, subset by bounding box and time, and save the variable as CF NetCDF.
- Implementations: `python:xarray.open_dataset`
- Runs: library script `python/fetch.opendap.xarray.py`, tested: NOAA PSL THREDDS: ERSST v5 sst, Gulf bbox -98,18,-80,31, 2020 (12x7x10, 12 s); OISST v2.1 daily {year} files, bbox -91,28,-89,30, 2023-12-25..2024-01-05 across two yearly files (12x8x8, 18 s), 2026-11-08

## Datasets

### World Ocean Atlas 2023 temperature and salinity climatology (`woa23-temperature-salinity`)
NOAA NCEI. global ocean, 102 standard depth levels to 5500 m, climatological months, seasons and annual (decadal averages 1955-2022), 1 and 0.25 degree. Cite WOA2023.
- A climatology, not observations; say so when using it for reference profiles.

### NOAA daily OISST v2.1 sea-surface temperature (`noaa-oisst-v2.1-daily`)
NOAA NCEI (distributed by NOAA PSL). global ocean, 1981-09-present, 0.25 degree, daily. Cite Reynolds2007, Huang2021oisst.

### NOAA daily OISST v2.1 sea-surface temperature anomalies (`noaa-oisst-v2.1-anomaly`)
NOAA NCEI (distributed by NOAA PSL). global ocean, 1981-09-present, 0.25 degree, daily (anomalies from the 1991-2020 climatology). Cite Huang2021oisst.

### NOAA Extended Reconstructed SST v5 (`noaa-ersst-v5-monthly`)
NOAA NCEI (distributed by NOAA PSL). global ocean, 1854-present, 2 degree, monthly. Cite Huang2017ersst.
