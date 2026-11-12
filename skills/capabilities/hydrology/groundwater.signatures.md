---
name: groundwater.signatures
description: Groundwater hydrograph signatures (Heudorfer et al. index set) (Land hydrology).
---

# Groundwater hydrograph signatures (Heudorfer et al. index set)

`groundwater.signatures` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[groundwater_level]`
- Out `file`: `table<static,$s>[groundwater_level]:signatures`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `orientation` | string (head, depth) |  | depth: larger values are deeper water (inverted before analysis) |

## Methods

### Heudorfer et al. groundwater dynamics indices (`sig.heudorfer2019`)
Compute the index set of Heudorfer et al. (2019) on the head series (inverted when given as depth): variability, seasonality, flashiness, baseflow, recession and pulse indices.
- References: Heudorfer2019 (Heudorfer, B., Haaf, E., Stahl, K., & Barthel, R. (2019). Index-based characterization and quantification of groundwater dynamics. Water Resources Research, 55(7), 5575–5592.)
- Implementations: `python:pastas.stats.signatures.summary`
- Validation sources: package_tests: Pastas test suite (stats.signatures)
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-groundwater-daily`, dataset `usgs-nwis-groundwater-field`, dataset `usgs-groundwater-field-area`, dataset `usgs-groundwater-daily-area`, dataset `ca-dwr-periodic-gwl`, dataset `ca-dwr-periodic-gwl-area`, dataset `usgs-ngwmn-levels`, `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.sgi` (Standardized Groundwater Index (SGI)), `groundwater.barometric_efficiency` (Barometric efficiency and barometric-response correction of water levels)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
