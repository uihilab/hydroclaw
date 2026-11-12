---
name: groundwater.sgi
description: Standardized Groundwater Index (SGI) (Land hydrology).
---

# Standardized Groundwater Index (SGI)

`groundwater.sgi` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[groundwater_level]`
- Out `file`: `series<monthly,$s>[groundwater_level]:standardized`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `orientation` | string (head, depth) |  |  |

## Methods

### Standardized Groundwater Index by normal scores per calendar month (`sgi.normal_scores`)
For each calendar month, rank the monthly mean heads and transform the ranks to standard normal scores; depth series are inverted so that negative values mean drier conditions.
- References: BloomfieldMarchant2013 (Bloomfield, J. P., & Marchant, B. P. (2013). Analysis of groundwater drought building on the standardised precipitation index approach. Hydrology and Earth System Sciences, 17(12), 4769–4787.)
- Implementations: `python:scipy.stats.norm.ppf`, `python:pastas.stats.sgi`
- Validation sources: reference_implementation: pastas.stats.sgi
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Method, base period and the drought threshold used.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.signatures` (Groundwater hydrograph signatures (Heudorfer et al. index set)), `groundwater.level_statistics` (Annual groundwater-level statistics and the percentile of the latest reading)
- Also accepted by 62 analyses that take any series.
