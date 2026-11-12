---
name: tide.harmonic_analysis
description: Tidal harmonic analysis with nodal corrections (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tidal harmonic analysis with nodal corrections

`tide.harmonic_analysis` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<hourly,$s>[sea_level]`
- Out `harmonics`: `table<static,$s>[sea_level]:harmonics`
- Out `fit`: `model<static,$s>[sea_level]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `constituents` | string[] |  | Constituent list; automatic Rayleigh selection when omitted |
| `rayleigh` | number | `1` |  |
| `nodal` | boolean | `true` |  |
| `robust` | boolean | `false` |  |

## Methods

### UTide harmonic analysis (`harmonic.utide`)
Use when: Default; gappy or irregular records, robust fit, Monte Carlo intervals.

Fit constituent amplitudes and Greenwich phases by ordinary or iteratively reweighted (robust) least squares, with constituents chosen automatically by the Rayleigh criterion; apply nodal and satellite corrections through time; estimate confidence intervals from the residual spectrum by Monte Carlo.
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: Codiga2011 (Codiga, D. L. (2011). Unified tidal analysis and prediction using the UTide Matlab functions (Technical Report 2011-01). Graduate School of Oceanography, University of Rhode Island.)
- Implementations: `python:utide.solve`
- Validation sources: package_tests: UTide test suite (comparison with the MATLAB UTide reference); published: NOAA CO-OPS published harmonic constituents for the same station
- Runs: library script `python/tide.utide.py`, tested: 2026-11-09, through the runner: CO-OPS 9414290 San Francisco, hourly heights 2023 (8,760 values), latitude 37.8063; M2, S2, N2, K1, O1 within 7 mm amplitude and 1.03 deg Greenwich phase of the NOAA published harmonic constants

### T_TIDE-style least-squares harmonic analysis (`harmonic.t_tide`)
Use when: R workflows; records up to about a year with inferred constituents.

Select constituents by the Rayleigh criterion with Foreman's inference and nodal corrections fixed at the record's central time; fit amplitudes and phases by least squares; report signal-to-noise ratios from the residual spectrum.
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: Pawlowicz2002 (Pawlowicz, R., Beardsley, B., & Lentz, S. (2002). Classical tidal harmonic analysis including error estimates in MATLAB using T_TIDE. Computers & Geosciences, 28(8), 929–937.); Kelley2018 (Kelley, D. E. (2018). Oceanographic analysis with R. Springer.)
- Implementations: `r:oce::tidem`
- Validation sources: published: NOAA CO-OPS published harmonic constituents for the same station
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Harmonic analysis with time-varying nodal corrections (TideHarmonics) (`harmonic.tideharmonics`)
Use when: Multi-year records, many constituents, nodal corrections through time.

Fit up to several hundred constituents by least squares, with nodal amplitude and phase corrections evaluated through time rather than fixed per year; suited to long, multi-year records.
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: Stephenson2017TideHarmonics (Stephenson, A. G. (2017). TideHarmonics: Harmonic analysis of tides [R package]. CRAN.)
- Implementations: `r:TideHarmonics::ftide`
- Validation sources: package_tests: TideHarmonics examples (Bristol Channel data)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Rijkswaterstaat hatyan harmonic analysis (`harmonic.hatyan`)
Use when: Fixed constituent set analysed per year (Dutch practice).

Fit a fixed constituent set by least squares with Schureman node factors and equilibrium arguments, optionally per year and vector-averaged across years (operational Dutch practice).
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: Deltares2024hatyan (Rijkswaterstaat & Deltares. (2024). hatyan: Tidal analysis and prediction [Python package]. GitHub.); Schureman1958 (Schureman, P. (1958). Manual of harmonic analysis and prediction of tides (Special Publication No. 98, revised 1940 edition reprinted 1958). U.S. Coast and Geodetic Survey.)
- Implementations: `python:hatyan.analysis`
- Validation sources: package_tests: hatyan test suite against Rijkswaterstaat reference analyses
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- Regular sampling interval: checked by `qaqc.completeness`

## Reporting
- Constituent, amplitude and Greenwich phase with intervals and signal-to-noise ratio, record period, latitude and nodal setting.

## Pitfalls
- Greenwich phase is time-zone dependent; compare phases only with input in UTC (GMT) and the same convention as the published constants.

## Where its data come from and go
- Fed by: dataset `noaa-coops-water-level-hourly`, dataset `noaa-coops-predictions`, dataset `uhslc-fast-delivery-hourly`, dataset `uhslc-research-quality-hourly`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `tide.prediction` (Astronomical tide prediction from harmonic constituents)
- Also accepted by 22 analyses that take any series.
