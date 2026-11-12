---
name: tide.prediction
description: Astronomical tide prediction from harmonic constituents (Physical oceanography, coastal hydrodynamics and sea level).
---

# Astronomical tide prediction from harmonic constituents

`tide.prediction` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<static,$s>[sea_level]:harmonics`
- In `fit`: `model<static,$s>[sea_level]:parameters (optional)`
- Out `file`: `series<{interval},$s>[sea_level]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `interval` | string (subdaily, hourly) | `"hourly"` |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `datum_offset` | number | `0` | Mean level (Z0) relative to the output datum |

## Methods

### UTide reconstruction (`prediction.utide`)
Use when: Default; prediction from a UTide analysis.

Sum the fitted constituents at the requested times with nodal and satellite corrections, plus the mean level.
- References: Codiga2011 (Codiga, D. L. (2011). Unified tidal analysis and prediction using the UTide Matlab functions (Technical Report 2011-01). Graduate School of Oceanography, University of Rhode Island.)
- Implementations: `python:utide.reconstruct`
- Validation sources: published: NOAA CO-OPS harmonic predictions (product=predictions)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### T_TIDE-style prediction (`prediction.t_tide`)
Use when: Prediction from a T_TIDE-style analysis in R.

Evaluate the harmonic model from the analysis at the requested times with nodal corrections.
- References: Pawlowicz2002 (Pawlowicz, R., Beardsley, B., & Lentz, S. (2002). Classical tidal harmonic analysis including error estimates in MATLAB using T_TIDE. Computers & Geosciences, 28(8), 929–937.); Kelley2018 (Kelley, D. E. (2018). Oceanographic analysis with R. Springer.)
- Implementations: `r:oce::predict.tidem`
- Validation sources: cross_implementation: oce::predict.tidem versus utide.reconstruct on the same constituents
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### TideHarmonics prediction (`prediction.tideharmonics`)
Use when: Prediction from a TideHarmonics fit of a multi-year record.

Evaluate the fitted harmonic model with time-varying nodal corrections over the requested period.
- References: Stephenson2017TideHarmonics (Stephenson, A. G. (2017). TideHarmonics: Harmonic analysis of tides [R package]. CRAN.)
- Implementations: `r:stats::predict`
- Validation sources: cross_implementation: TideHarmonics versus utide.reconstruct
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Prediction from published NOAA harmonic constants (`prediction.noaa_harmonic`)
Use when: Prediction at a CO-OPS station from `noaa-coops-harmonic-constituents`.

Sum the published constituents (amplitude and Greenwich epoch) with Schureman node factors and equilibrium arguments for each year; add Z0 so the prediction refers to the requested datum.
- References: Schureman1958 (Schureman, P. (1958). Manual of harmonic analysis and prediction of tides (Special Publication No. 98, revised 1940 edition reprinted 1958). U.S. Coast and Geodetic Survey.)
- Implementations: `python:hatyan.prediction`
- Validation sources: published: NOAA CO-OPS harmonic predictions (product=predictions)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `noaa-coops-harmonic-constituents`, `tide.harmonic_analysis` (Tidal harmonic analysis with nodal corrections)
- Feeds: `sealevel.inverse_barometer` (Inverse-barometer correction of sea level)
- Also accepted by 62 analyses that take any series.
