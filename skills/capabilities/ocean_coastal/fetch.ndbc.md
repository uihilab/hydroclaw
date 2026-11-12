---
name: fetch.ndbc
description: NOAA NDBC buoy historical files (standard meteorological, spectral wave) (Physical oceanography, coastal hydrodynamics and sea level).
---

# NOAA NDBC buoy historical files (standard meteorological, spectral wave)

`fetch.ndbc` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `station` | string |  |  |
| `product` | string (stdmet, swden, swdir, swdir2, swr1, swr2) |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### NDBC historical file reader (`fetch.ndbc.files`)
Download the station's yearly historical files for the product, parse the fixed-width tables, set missing codes (99, 999, 9999) to missing and build a UTC time index.
- References: NDBC (NOAA National Data Buoy Center. (2024). Historical standard meteorological and spectral wave data. NOAA National Weather Service.)
- Implementations: `python:mhkit.wave.io.ndbc.request_data`, `python:searvey.fetch_ndbc_station`
- Runs: library script `python/fetch.ndbc.files.searvey.py`, tested: NDBC 42040, swden 2023-08 (1478 rows x 47 frequencies, 4 s), 2026-11-08; stdmet fails cleanly: searvey's ndbc-api stdmet parser returns an empty table under pandas 2.3; library script `python/fetch.ndbc.files.py`, tested: NDBC 42040 (W Gulf of Mexico), stdmet 2023-08 (4451 10-min rows, 13 variables, NDBC missing codes set per column), 2026-11-08

## Datasets

### NDBC standard meteorological buoy data (`ndbc-stdmet`)
NOAA National Data Buoy Center. NDBC and partner moored buoys and C-MAN stations (U.S. coasts, Great Lakes, open ocean), 1970s-present (station dependent), hourly (10-minute recent). Cite NDBC.

### NDBC spectral wave density (`ndbc-spectral-wave`)
NOAA National Data Buoy Center. NDBC wave-measuring buoys, 1990s-present (station dependent), hourly, 0.02-0.485 Hz. Cite NDBC.
