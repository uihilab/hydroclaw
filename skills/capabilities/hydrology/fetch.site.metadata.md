---
name: fetch.site.metadata
description: Gage metadata and drainage area (Land hydrology).
---

# Gage metadata and drainage area

`fetch.site.metadata` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,point>[drainage_area]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |

## Methods

### USGS monitoring-location metadata (`fetch.nwis_monitoring_location`)
Request the monitoring-location record; return name, coordinates, datum, HUC and drainage area converted from mi2 to km2.
- References: USGS_NWIS ()
- Implementations: `r:dataRetrieval::read_waterdata_monitoring_location`, `python:dataretrieval.waterdata.get_monitoring_locations`
- Runs: through `hydro-fetch-usgs` (no separate library entry)

Skills that run this capability: `hydro-fetch-usgs` (validated).

## Datasets

### USGS monitoring-location metadata (`usgs-nwis-site`)
U.S. Geological Survey. U.S. monitoring locations, static. Cite USGS_NWIS.

## Where its data come from and go
- Feeds: `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `balance.catchment` (Catchment water balance), `waterquality.yield` (Constituent yields: annual loads per unit drainage area)
- Also accepted by 22 analyses that take any series.
