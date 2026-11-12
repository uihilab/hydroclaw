---
name: fetch.streamflow.sites
description: Stream gages in an area with drainage area and length of the daily discharge record (Land hydrology).
---

# Stream gages in an area with drainage area and length of the daily discharge record

`fetch.streamflow.sites` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,stations>[discharge]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  | west, south, east, north (decimal degrees) |
| `min_years` | number | `0` |  |
| `parameter_code` | string | `"00060"` |  |

## Methods

### USGS stream gages in a bounding box (`fetch.nwis_stream_gages`)
List monitoring locations of site type ST in the box from the Water Data API, join the begin and end of each daily-mean series of the parameter, and rank the gages by record length.
- References: USGS_NWIS ()
- Implementations: `python:requests.get`
- Runs: through `hydro-fetch-usgs` (no separate library entry)

Skills that run this capability: `hydro-fetch-usgs` (validated).

## Datasets

### USGS stream gages (monitoring locations) with daily discharge records (`usgs-stream-gages`)
U.S. Geological Survey. U.S. and territories, static, per gage. Cite USGS_NWIS.
