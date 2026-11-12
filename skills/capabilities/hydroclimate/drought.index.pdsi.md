---
name: drought.index.pdsi
description: Palmer Drought Severity Index (original or self-calibrated) with PHDI and Z-index (Hydroclimatology and land–atmosphere).
---

# Palmer Drought Severity Index (original or self-calibrated) with PHDI and Z-index

`drought.index.pdsi` · Hydroclimatology and land–atmosphere · Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[precipitation,reference_evapotranspiration]`
- Out `file`: `series<monthly,$s>[drought_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `awc` | number |  | Available water capacity of the soil (mm) |
| `calibration_start` | string |  |  |
| `calibration_end` | string |  |  |

## Methods

### Palmer Drought Severity Index (two-layer water balance) (`pdsi.palmer`)
Use when: Comparison with US drought monitoring.

Run Palmer's two-layer soil water balance with monthly P and PET and the soil's available water capacity; derive CAFEC precipitation from coefficients calibrated over the calibration period; compute the moisture anomaly Z and accumulate it with Palmer's duration factors and backtracking rules into PDSI, PHDI and PMDI.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Palmer1965 (Palmer, W. C. (1965). Meteorological drought (Research Paper No. 45). U.S. Weather Bureau.)
- Implementations: `python:climate_indices.palmer.pdsi`
- Validation sources: published: NOAA NCEI nClimDiv PDSI, PHDI, PMDI and Z-index by climate division (climdiv-pdsidv, phdidv, pmdidv, zndxdv)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Self-calibrating PDSI (Wells) (`pdsi.self_calibrated`)
Run the Palmer water balance as for PDSI, but calibrate the climatic characteristic and the duration factors at each site from its own record so that the 2nd and 98th percentiles of the index map to −4 and +4.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Wells2004 (Wells, N., Goddard, S., & Hayes, M. J. (2004). A self-calibrating Palmer Drought Severity Index. Journal of Climate, 17(12), 2335–2351.)
- Validation sources: cross_implementation: scPDSI R package (archived on CRAN in 2021; source still available)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Pitfalls
- The original PDSI has a fixed, built-in timescale (roughly 9–12 months) and is not spatially comparable; prefer SPEI for cross-region work.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 62 analyses that take any series.
