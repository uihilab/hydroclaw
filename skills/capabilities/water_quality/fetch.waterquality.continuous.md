---
name: fetch.waterquality.continuous
description: USGS continuous (instantaneous) or daily water-quality sensor values (Water quality).
---

# USGS continuous (instantaneous) or daily water-quality sensor values

`fetch.waterquality.continuous` · Water quality · Water-quality samples, sensors, assessments and model outputs. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<$t,point>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `parameter_code` | string[] |  | e.g. 00010 temperature, 00095 specific conductance, 00300 DO, 63680 turbidity, 99133 nitrate, 80154 SSC, 80155 sediment discharge |
| `service` | string (continuous, daily) | `"continuous"` |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### USGS Water Data API continuous and daily values (`wq.fetch.nwis_sensor`)
Request instantaneous (continuous) or daily values for the site and parameter codes from the USGS Water Data OGC API; keep approval status and qualifiers; convert units to canonical.
- References: USGS_NWIS (); DeCicco2024dataRetrieval (De Cicco, L. A., Hirsch, R. M., Lorenz, D., Watkins, W. D., & Johnson, M. (2024). dataRetrieval: R packages for discovering and retrieving water data available from U.S. federal hydrologic web services. U.S. Geological Survey software release.)
- Implementations: `python:dataretrieval.waterdata.get_continuous`, `python:dataretrieval.waterdata.get_daily`, `r:dataRetrieval::read_waterdata_continuous`, `r:dataRetrieval::read_waterdata_daily`
- Validation sources: cross_implementation: dataretrieval (Python) versus dataRetrieval (R)
- Runs: library script `python/wq.fetch.nwis_sensor.py`, tested: USGS-01491000 Choptank MD: continuous 00010/00095/00300/63680/99133 2024-06-01..07 2874 rows (12 s); daily 00010,99133 June 2024 180 rows (15 s); run 2026-11-05; library script `r/wq.fetch.nwis_sensor.R`, tested: USGS-01491000 Choptank MD: continuous 5 pcodes 2024-06-01..07 2874 rows (8 s); daily 00010,99133 June 2024 180 rows (8 s); same as python, run 2026-11-05

## Datasets

### USGS continuous water-quality sensors (instantaneous values) (`usgs-continuous-wq`)
USGS. USGS continuous water-quality monitors, United States, about 2007-present online (varies by site), 5-60 minutes. Cite USGS_NWIS.

### USGS daily water-quality statistics (water temperature, specific conductance, dissolved oxygen) (`usgs-daily-wq`)
USGS. United States, 1950s-present (varies by site). Cite USGS_NWIS.

### USGS daily suspended-sediment concentration and discharge (load) (`usgs-daily-sediment`)
USGS. USGS sediment stations, United States, 1940s-present (mostly historical). Cite USGS_NWIS.
