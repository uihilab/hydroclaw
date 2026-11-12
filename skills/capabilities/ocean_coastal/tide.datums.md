---
name: tide.datums
description: Tidal datums (MHHW, MHW, MSL, MTL, MLW, MLLW, GT) from water levels (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tidal datums (MHHW, MHW, MSL, MTL, MLW, MLLW, GT) from water levels

`tide.datums` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<hourly,$s>[sea_level]`
- In `control`: `series<hourly,$s>[sea_level] (optional)`
- In `control_datums`: `table<static,$s>[tidal_datum] (optional)`
- Out `file`: `table<static,$s>[tidal_datum]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `epoch_start` | string | `"1983-01-01"` |  |
| `epoch_end` | string | `"2001-12-31"` |  |

## Methods

### NOAA tidal datums by first reduction over the National Tidal Datum Epoch (`datums.noaa_first_reduction`)
Use when: MHHW to MLLW from a 19-year record over the 1983–2001 epoch.

Identify each high and low water (and higher high, lower low) from the water-level record; compute monthly means of high and low waters and hourly heights; average over the 19-year epoch (1983-2001) to obtain MHHW, MHW, MSL, MTL, DTL, MLW, MLLW and the ranges GT and MN.
- Assumes Datums computed over, or reduced to, a full 19-year National Tidal Datum Epoch: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: NOAA2003datums (National Oceanic and Atmospheric Administration. (2003). Computational techniques for tidal datums handbook (NOAA Special Publication NOS CO-OPS 2). NOAA National Ocean Service.)
- Implementations: `python:hatyan.calc_HWLW`, `r:VulnToolkit::HL`
- Validation sources: published: NOAA CO-OPS published datums for the station (product=datums)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Datums for short series by simultaneous comparison with a control station (`datums.simultaneous_comparison`)
Compare simultaneous monthly means (or tide-by-tide values) at the subordinate and control stations; adjust to the 19-year epoch with the control's accepted datums by the standard method for mixed tides or the modified-range-ratio method for semidiurnal tides.
- References: NOAA2003datums (National Oceanic and Atmospheric Administration. (2003). Computational techniques for tidal datums handbook (NOAA Special Publication NOS CO-OPS 2). NOAA National Ocean Service.)
- Validation sources: published: NOAA CO-OPS published datums at subordinate stations
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Datums computed over, or reduced to, a full 19-year National Tidal Datum Epoch: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `noaa-coops-water-level-hourly`, dataset `noaa-coops-predictions`, dataset `noaa-coops-datums`, dataset `uhslc-fast-delivery-hourly`, dataset `uhslc-research-quality-hourly`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `sealevel.extremes.still_water` (Extreme still-water levels from monthly extremes (exceedance probability levels)), `sealevel.htf_days` (High-tide (minor) flooding day counts against a flood threshold)
- Also accepted by 21 analyses that take any series.
