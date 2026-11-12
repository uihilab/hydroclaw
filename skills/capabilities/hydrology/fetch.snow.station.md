---
name: fetch.snow.station
description: Daily snow-station data (SWE, precipitation, temperature, snow depth) (Land hydrology).
---

# Daily snow-station data (SWE, precipitation, temperature, snow depth)

`fetch.snow.station` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<daily,point>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `station` | string |  | Station triplet, e.g. 1050:CO:SNTL |
| `elements` | string[] | `["WTEQ","PREC","TAVG","SNWD"]` |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### NRCS SNOTEL daily data (`fetch.snotel`)
Request daily SWE, accumulated precipitation, mean air temperature and snow depth for the station triplet; difference accumulated precipitation into daily totals (negative steps set missing); convert in to mm and degF to degC.
- References: Serreze1999 (Serreze, M. C., Clark, M. P., Armstrong, R. L., McGinnis, D. A., & Pulwarty, R. S. (1999). Characteristics of the western United States snowpack from snowpack telemetry (SNOTEL) data. Water Resources Research, 35(7), 2145–2160.)
- Implementations: `r:snotelr::snotel_download`, `python:metloom.pointdata.SnotelPointData`
- Validation sources: cross_implementation: snotelr versus metloom for one station-year
- Runs: library script `r/fetch.snotel.R`, tested: SNOTEL 663:CO:SNTL Niwot CO, 2023-10-01..2024-06-30, 274 days, WTEQ/PREC/TAVG/SNWD, ~20 s, run 2026-11-08; library script `python/fetch.snotel.py`, tested: SNOTEL 663:CO:SNTL Niwot CO, 2023-10-01..2024-06-30, 274 days, WTEQ/PREC/TAVG/SNWD, matches snotelr, ~20 s, run 2026-11-08

## Datasets

### NRCS SNOTEL daily SWE, precipitation, temperature and snow depth (`nrcs-snotel-daily`)
USDA NRCS National Water and Climate Center. About 900 stations, western U.S. and Alaska, late 1970s–present, daily. Cite Serreze1999.
