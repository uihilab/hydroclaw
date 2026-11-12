---
name: fetch.climate.projections
description: CMIP6 model output from cloud catalogues (Pangeo) or ESGF (Hydroclimatology and land–atmosphere).
---

# CMIP6 model output from cloud catalogues (Pangeo) or ESGF

`fetch.climate.projections` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<$t,grid>[$v]:simulated`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `source_id` | string[] |  | Models; omit for all available |
| `experiment_id` | string[] | `["historical","ssp245","ssp585"]` |  |
| `member_id` | string | `"r1i1p1f1"` |  |
| `table_id` | string (day, Amon, Omon) | `"Amon"` |  |
| `variable_id` | string[] |  |  |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### CMIP6 from the Pangeo cloud catalogue or ESGF (`fetch.cmip6_cloud`)
Search the catalogue by source, experiment, member, table and variable; open the matching Zarr stores (or ESGF files), subset space and time, convert units, and stack models along a member dimension.
- References: Eyring2016 (Eyring, V., Bony, S., Meehl, G. A., Senior, C. A., Stevens, B., Stouffer, R. J., & Taylor, K. E. (2016). Overview of the Coupled Model Intercomparison Project Phase 6 (CMIP6) experimental design and organization. Geoscientific Model Development, 9(5), 1937–1958.)
- Implementations: `python:intake.open_esm_datastore`, `python:pyesgf.search.SearchConnection`
- Runs: library script `python/fetch.cmip6_cloud.py`, tested: Pangeo GCS, GFDL-ESM4 historical r1i1p1f1 Amon tas, bbox -106,39.5,-104.5,40.5 (Boulder), 2010-2012: 36 months x 2 x 1 cells (gr1), degC; run 2026-11-08; library script `python/fetch.cmip6_cloud.pyesgf.py`, tested: ESGF DKRZ index + OPeNDAP, MPI-ESM1-2-LR historical r1i1p1f1 Amon tas, bbox -106,39.5,-104.5,40.5, 2010-2012: 36 months x 1 x 1 cell, degC; run 2026-11-08

## Datasets

### CMIP6 monthly model output on Pangeo cloud (Zarr) (`cmip6-pangeo-monthly`)
WCRP CMIP6 via Pangeo / Google Cloud public datasets. Global, 1850–2100 (historical and ScenarioMIP), model native (~0.7–2.8°). Cite Eyring2016.
- CMIP6 `pr` is a mass flux in kg m-2 s-1 (CMIP6 data request); multiply by 86400 for mm d-1 at registration.

### CMIP6 daily model output on Pangeo cloud (Zarr) (`cmip6-pangeo-daily`)
WCRP CMIP6 via Pangeo / Google Cloud public datasets. Global, 1850–2100 (historical and ScenarioMIP), model native. Cite Eyring2016.
- CMIP6 `pr` is a mass flux in kg m-2 s-1 (CMIP6 data request); multiply by 86400 for mm d-1 at registration.
