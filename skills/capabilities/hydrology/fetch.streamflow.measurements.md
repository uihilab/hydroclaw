---
name: fetch.streamflow.measurements
description: Field measurements of gage height and discharge (Land hydrology).
---

# Field measurements of gage height and discharge

`fetch.streamflow.measurements` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<instant,point>[stage,discharge]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### USGS field measurements of gage height and discharge (`fetch.nwis_field_measurements`)
Request field measurements for the site; pair the gage height and discharge of each visit; keep the measurement rating (excellent to poor); convert units.
- References: USGS_NWIS ()
- Implementations: `r:dataRetrieval::read_waterdata_field_measurements`, `python:dataretrieval.waterdata.get_field_measurements`
- Runs: library script `python/fetch.nwis_field_measurements.py`, tested: USGS 01491000 Choptank River MD, 2023-01-01..2024-12-31, 21 visits (Q paired with gage height, ratings kept), 11 s, run 2026-11-05; library script `r/fetch.nwis_field_measurements.R`, tested: USGS 01491000 Choptank River MD, 2023-01-01..2024-12-31, 21 visits, identical to python, 13 s, run 2026-11-05

## Datasets

### USGS field measurements (gage height and discharge) (`usgs-nwis-field-measurements`)
U.S. Geological Survey. U.S. streamgages, varies by site–present, per site visit. Cite USGS_NWIS.

## Where its data come from and go
- Feeds: `flood.inundation.simulation` (Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall), `rating.curve.fit` (Fit a stage-discharge rating curve to field measurements), `rating.curve.apply` (Discharge from stage through a rating curve), `routing.channel` (Channel flood routing of an inflow hydrograph), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 70 analyses that take any series.
