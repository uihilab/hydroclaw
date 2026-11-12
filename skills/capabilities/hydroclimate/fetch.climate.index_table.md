---
name: fetch.climate.index_table
description: Published monthly climate-mode index tables (NOAA CPC, NCEI, PSL) (Hydroclimatology and land–atmosphere).
---

# Published monthly climate-mode index tables (NOAA CPC, NCEI, PSL)

`fetch.climate.index_table` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<monthly,region>[climate_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `index` | string (oni, roni, nino34, nao, ao, pna, pdo, amo) |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### Read published climate-index tables (`fetch.index_tables`)
Download the agency table for the index (CPC ONI, RONI, NAO; NCEI PDO; PSL AMO), reshape year-by-month layouts to one row per month, and set missing-value codes to missing.
- Implementations: `python:pandas.read_csv`, `r:rsoi::download_oni`, `r:rsoi::download_pdo`, `r:rsoi::download_nao`
- Runs: library script `python/fetch.index_tables.py`, tested: oni, roni, nino34, nao, ao, pna, pdo 2015-2023 (108 months each, no gaps); amo 2015-2023 (97 months: PSL table ends 2023-01); run 2026-11-08; library script `r/fetch.index_tables.R`, tested: oni, nino34, roni, pdo, nao, ao 2015-2023 (108 months each; roni matches CPC table); run 2026-11-08

## Datasets

### NOAA CPC climate-mode index tables (ONI, RONI, NAO, AO, PNA) (`cpc-teleconnection-indices`)
NOAA Climate Prediction Center. Index regions, 1950–present, monthly. Cite Huang2017ersst.

### NOAA NCEI Pacific Decadal Oscillation index (ERSSTv5) (`ncei-pdo`)
NOAA NCEI. North Pacific poleward of 20°N, 1854–present, monthly. Cite Mantua1997, Huang2017ersst.

### NOAA PSL Atlantic Multidecadal Oscillation index (unsmoothed, long) (`psl-amo`)
NOAA Physical Sciences Laboratory. North Atlantic 0–70°N, 1856–present, monthly. Cite Enfield2001.

## Where its data come from and go
- Feeds: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index), `teleconnection.lagged_correlation` (Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields))
- Also accepted by 61 analyses that take any series.
