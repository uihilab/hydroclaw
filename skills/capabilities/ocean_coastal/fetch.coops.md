---
name: fetch.coops
description: NOAA CO-OPS Data and Metadata APIs (water levels, predictions, datums, harmonic constituents, sea level trends) (Physical oceanography, coastal hydrodynamics and sea level).
---

# NOAA CO-OPS Data and Metadata APIs (water levels, predictions, datums, harmonic constituents, sea level trends)

`fetch.coops` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `station` | string |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `product` | string (water_level, hourly_height, high_low, monthly_mean, predictions, datums, harcon, sealvltrends) |  |  |
| `datum` | string | `"MSL"` |  |
| `units` | string | `"metric"` |  |
| `time_zone` | string | `"gmt"` |  |

## Methods

### NOAA CO-OPS API client (`fetch.coops.api`)
Request the product for the station and period from the CO-OPS Data API (datagetter) in metric units and GMT, in blocks within the API's per-request limits; constituents and datums come from the Metadata API.
- References: NOAACOOPS (NOAA Center for Operational Oceanographic Products and Services. (2024). CO-OPS Data API and Metadata API. NOAA National Ocean Service.)
- Implementations: `python:noaa_coops.Station.get_data`, `python:searvey.fetch_coops_station`, `r:VulnToolkit::noaa`
- Runs: library script `python/fetch.coops.api.searvey.py`, tested: CO-OPS 8761724 Grand Isle LA, hourly_height MSL 2023-08-01..31 (744 rows, 9 s) and predictions 2023-08-01..07 (168 rows), 2026-11-08; library script `python/fetch.coops.api.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

## Datasets

### NOAA CO-OPS verified hourly water levels (`noaa-coops-water-level-hourly`)
NOAA CO-OPS. U.S. and territories tide gauges (National Water Level Observation Network), station dependent, some from the 1800s to present, hourly (6-minute via product=water_level). Cite NOAACOOPS.
- Hourly heights miss peaks between hours; 6-minute data (product=water_level) give higher maxima.

### NOAA CO-OPS monthly mean sea level and monthly extremes (`noaa-coops-msl-monthly`)
NOAA CO-OPS. U.S. and territories tide gauges, 1850s-present (station dependent), monthly. Cite NOAACOOPS.

### NOAA CO-OPS tide predictions (`noaa-coops-predictions`)
NOAA CO-OPS. U.S. harmonic and subordinate tide stations, any period (computed), hourly or 6-minute. Cite NOAACOOPS.

### NOAA CO-OPS tidal datums (1983-2001 NTDE) (`noaa-coops-datums`)
NOAA CO-OPS. U.S. and territories tide stations, National Tidal Datum Epoch 1983-2001. Cite NOAACOOPS, NOAA2003datums.

### NOAA CO-OPS accepted harmonic constituents (`noaa-coops-harmonic-constituents`)
NOAA CO-OPS. U.S. harmonic tide stations, static (accepted analysis). Cite NOAACOOPS.

### NOAA CO-OPS relative sea level trends (`noaa-coops-sea-level-trends`)
NOAA CO-OPS. U.S. and global tide gauges analysed by CO-OPS, station record to the latest update. Cite NOAACOOPS, Zervas2009sltrends.
