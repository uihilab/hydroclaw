---
name: fetch.ocean_http
description: Published ocean tables over HTTP (sea-level rise scenarios, GNSS velocities) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Published ocean tables over HTTP (sea-level rise scenarios, GNSS velocities)

`fetch.ocean_http` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `url` | string |  |  |
| `lat` | number |  |  |
| `lon` | number |  |  |

## Methods

### Published table download (`fetch.http.pandas`)
Download the published table (CSV or whitespace-delimited text) and keep the rows nearest the requested location.
- Implementations: `python:pandas.read_csv`
- Runs: library script `python/fetch.http.pandas.py`, tested: Boulder CO 40.01,-105.27: USDM CountyStatistics (FIPS 08013 via Census geocoder) 2000-01-04..2026-11-03 (1401 weekly rows, 5 s); NOAA Atlas 14 PFDS pds depth english with 90% bounds (190 rows, 5 s), 2026-11-08

## Datasets

### Interagency 2022 sea-level rise scenarios (tide gauges and 1-degree grid) (`noaa-slr-scenarios-2022`)
NOAA / U.S. Interagency Sea Level Rise Task Force. U.S. tide gauges and 1-degree coastal grid, 2020-2150 by decade, relative to a 2000 baseline. Cite Sweet2022.

### Nevada Geodetic Laboratory MIDAS GNSS station velocities (`ngl-gnss-midas-velocities`)
Nevada Geodetic Laboratory, University of Nevada, Reno. about 20 000 GNSS stations worldwide, station records from the 1990s onward. Cite Blewitt2016, Blewitt2018.
