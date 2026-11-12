---
name: fetch.uhslc_erddap
description: UHSLC tide-gauge data from the UHSLC ERDDAP server (Physical oceanography, coastal hydrodynamics and sea level).
---

# UHSLC tide-gauge data from the UHSLC ERDDAP server

`fetch.uhslc_erddap` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `station` | string |  | UHSLC station id |
| `dataset_id` | string |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### UHSLC ERDDAP tabledap request (`fetch.uhslc.erddap`)
Query the UHSLC ERDDAP tabledap dataset for the station and period and convert sea level from mm to m.
- References: Caldwell2015 (Caldwell, P. C., Merrifield, M. A., & Thompson, P. R. (2015). Sea level measured by tide gauges from global oceans — the Joint Archive for Sea Level holdings (NCEI Accession 0019568), Version 5.5. NOAA National Centers for Environmental Information.)
- Implementations: `python:erddapy.ERDDAP`
- Runs: library script `python/fetch.uhslc.erddap.py`, tested: UHSLC 57 Honolulu, global_hourly_rqds 2020-01 (744 rows) and global_hourly_fast 2025-06 (720 rows), 5 s, 2026-11-08

## Datasets

### UHSLC fast-delivery hourly sea level (`uhslc-fast-delivery-hourly`)
University of Hawaii Sea Level Center. global tide gauges (GLOSS and others), recent years, released within 1-2 months, hourly. Cite Caldwell2015.

### UHSLC research-quality hourly sea level (JASL) (`uhslc-research-quality-hourly`)
University of Hawaii Sea Level Center. global tide gauges, 1800s-about one year before present (station dependent), hourly (daily in global_daily_rqds). Cite Caldwell2015.
