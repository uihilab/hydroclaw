---
name: fetch.copernicus_marine
description: Copernicus Marine Service products through the Copernicus Marine Toolbox (Physical oceanography, coastal hydrodynamics and sea level).
---

# Copernicus Marine Service products through the Copernicus Marine Toolbox

`fetch.copernicus_marine` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `dataset_id` | string |  |  |
| `variables` | string[] |  |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `depth_min` | number |  |  |
| `depth_max` | number |  |  |

## Methods

### Copernicus Marine Toolbox subset (`fetch.copernicus_marine.toolbox`)
Subset the dataset by variables, bounding box, depth range and period with the Copernicus Marine Toolbox using the user's stored credentials and save CF NetCDF.
- References: CMEMS (Copernicus Marine Service. (2024). Copernicus Marine Data Store and Copernicus Marine Toolbox. Mercator Ocean International.)
- Implementations: `python:copernicusmarine.subset`, `python:copernicusmarine.open_dataset`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### Copernicus Marine GLORYS12V1 global ocean physics reanalysis (`cmems-glorys12-reanalysis`)
Copernicus Marine Service (Mercator Ocean International). global ocean, 50 levels, 1993-present (interim extension), 1/12 degree, daily and monthly. Access needs credentials (copernicusmarine). Cite Lellouche2021, CMEMS.
- A reanalysis, not observations; say so when using it for reference profiles.

### Copernicus Marine (DUACS) global gridded sea-level anomalies, multi-mission L4 (`cmems-altimetry-l4-sla`)
Copernicus Marine Service (CLS/CNES DUACS). global ocean, 1993-present (delayed time), 0.125 degree, daily. Access needs credentials (copernicusmarine). Cite Taburet2019, CMEMS.
