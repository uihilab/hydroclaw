---
name: fetch.waterquality.samples
description: Discrete water-quality samples (Water Quality Portal or USGS Samples) (Water quality).
---

# Discrete water-quality samples (Water Quality Portal or USGS Samples)

`fetch.waterquality.samples` · Water quality · Water-quality samples, sensors, assessments and model outputs. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<instant,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  | Monitoring-location id, e.g. USGS-01491000 |
| `bbox` | number[] |  |  |
| `huc` | string |  |  |
| `characteristic` | string |  | WQX characteristic name, e.g. 'Nitrate' |
| `parameter_code` | string |  | USGS parameter code, e.g. 00631 |
| `start` | string |  |  |
| `end` | string |  |  |
| `service` | string (wqp, usgs_samples) | `"wqp"` |  |

## Methods

### Water Quality Portal and USGS Samples retrieval (`wq.fetch.wqp`)
Query the Water Quality Portal (WQX 3.0 results) or the USGS Samples service by site, area, characteristic and dates; keep result value, unit, detection condition and remark; convert to the canonical unit of the variable and write one row per sample.
- References: Read2017wqp (Read, E. K., Carr, L., De Cicco, L., Dugan, H. A., Hanson, P. C., Hart, J. A., Kreft, J., Read, J. S., & Winslow, L. A. (2017). Water quality data for national-scale aquatic research: The Water Quality Portal. Water Resources Research, 53(2), 1735-1745.); DeCicco2024dataRetrieval (De Cicco, L. A., Hirsch, R. M., Lorenz, D., Watkins, W. D., & Johnson, M. (2024). dataRetrieval: R packages for discovering and retrieving water data available from U.S. federal hydrologic web services. U.S. Geological Survey software release.)
- Implementations: `python:dataretrieval.wqp.get_results`, `python:dataretrieval.waterdata.get_samples`, `r:dataRetrieval::readWQPdata`, `r:dataRetrieval::read_waterdata_samples`
- Validation sources: cross_implementation: dataretrieval (Python) versus dataRetrieval (R) on the same site and characteristic
- Runs: library script `python/wq.fetch.wqp.py`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows (23 s); wqp characteristic Nitrate 2023 48 rows (18 s); usgs_samples pcode 00631 2023 30 rows (14 s); run 2026-11-05; library script `python/wq.fetch.wqp.py`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows (23 s); wqp characteristic Nitrate 2023 48 rows (18 s); usgs_samples pcode 00631 2023 30 rows (14 s); run 2026-11-05; library script `python/wq.fetch.wqp.py`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows (23 s); wqp characteristic Nitrate 2023 48 rows (18 s); usgs_samples pcode 00631 2023 30 rows (14 s); run 2026-11-05; library script `r/wq.fetch.wqp.R`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows; wqp Nitrate 2023 48 rows; usgs_samples 00631 2023 30 rows; ~20 s each, same as python, run 2026-11-05; library script `r/wq.fetch.wqp.R`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows; wqp Nitrate 2023 48 rows; usgs_samples 00631 2023 30 rows; ~20 s each, same as python, run 2026-11-05; library script `r/wq.fetch.wqp.R`, tested: USGS-01491000 Choptank MD: wqp pcode 80154 2022-2023 49 rows; wqp Nitrate 2023 48 rows; usgs_samples 00631 2023 30 rows; ~20 s each, same as python, run 2026-11-05

## Checks
- Concentrations are in mg L-1 (canonical unit).

## Datasets

### Water Quality Portal discrete samples at a monitoring location (`wqp-samples-site`)
USGS, EPA and NWQMC (Water Quality Portal). United States (USGS, EPA STORET/WQX, state, tribal and local organizations), 1900s-present (varies by site). Cite Read2017wqp.

### Water Quality Portal discrete samples for many sites in an area (`wqp-samples-region`)
USGS, EPA and NWQMC (Water Quality Portal). United States, 1900s-present. Cite Read2017wqp.

### USGS Samples database (discrete water-quality samples, modernized service) (`usgs-samples`)
USGS. USGS monitoring locations, United States, 1900s-present. Cite USGS_NWIS.
