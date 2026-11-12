---
name: sealevel.htf_days
description: High-tide (minor) flooding day counts against a flood threshold (Physical oceanography, coastal hydrodynamics and sea level).
---

# High-tide (minor) flooding day counts against a flood threshold

`sealevel.htf_days` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[sea_level]`
- In `datums`: `table<static,$s>[tidal_datum]`
- Out `file`: `series<annual,$s>[count]:counts`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold_m` | number |  | Threshold above MHHW; derived from the great diurnal range when omitted |
| `year_start_month` | integer | `5` | NOAA meteorological year May-April |

## Methods

### High-tide flooding days with the NOAA derived minor threshold (`htf.noaa_derived`)
Use when: No local threshold; derived threshold 0.04 GT + 0.50 m above MHHW.

Set the minor flood threshold to 0.04 × great diurnal range + 0.50 m above MHHW; count days whose maximum water level reaches the threshold in each meteorological year (May-April), excluding years with insufficient data.
- References: Sweet2018 (Sweet, W. V., Dusek, G., Obeysekera, J., & Marra, J. J. (2018). Patterns and projections of high tide flooding along the U.S. coastline using a common impact threshold (NOAA Technical Report NOS CO-OPS 086). NOAA National Ocean Service.)
- Implementations: `python:pandas.DataFrame.groupby`
- Validation sources: published: NOAA annual high tide flooding outlook (observed annual flood days per station)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### High-tide flooding days with a local impact threshold (`htf.local_threshold`)
Use when: A local NWS minor flood threshold is available.

Use the station's local minor flood threshold (NWS impact-based, expressed above MHHW) supplied as threshold_m; count days whose maximum water level reaches it in each meteorological year.
- References: Sweet2018 (Sweet, W. V., Dusek, G., Obeysekera, J., & Marra, J. J. (2018). Patterns and projections of high tide flooding along the U.S. coastline using a common impact threshold (NOAA Technical Report NOS CO-OPS 086). NOAA National Ocean Service.)
- Implementations: `python:pandas.DataFrame.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- The flood threshold and how it was set.

## Where its data come from and go
- Fed by: dataset `noaa-coops-datums`, `tide.datums` (Tidal datums (MHHW, MHW, MSL, MTL, MLW, MLLW, GT) from water levels)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 63 analyses that take any series.
