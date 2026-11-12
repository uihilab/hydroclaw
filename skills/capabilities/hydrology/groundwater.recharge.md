---
name: groundwater.recharge
description: Groundwater recharge from water levels (Land hydrology).
---

# Groundwater recharge from water levels

`groundwater.recharge` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[groundwater_level]`
- In `stresses`: `series<daily,*>[precipitation,reference_evapotranspiration] (optional)`
- Out `file`: `series<annual,$s>[recharge]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `specific_yield` | number |  |  |
| `year_start_month` | integer | `10` |  |

## Methods

### Water-table-fluctuation method (`rch.wtf`)
Use when: Unconfined aquifer with a shallow water table and rises from discrete events.

For each rise in water level, measure the rise as the difference between the peak and the extrapolated antecedent recession; recharge is specific yield times the summed rises per water year.
- References: HealyCook2002 (Healy, R. W., & Cook, P. G. (2002). Using groundwater levels to estimate recharge. Hydrogeology Journal, 10, 91–109.); HeppnerNimmo2005 (Heppner, C. S., & Nimmo, J. R. (2005). A computer program for predicting recharge with a master recession curve. U.S. Geological Survey Scientific Investigations Report 2005-5172.)
- Implementations: `python:numpy.polyfit`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

### Recharge from a nonlinear transfer-function noise model (`rch.pastas_nonlinear`)
Use when: Recharge from precipitation and evaporation stresses, with long daily records.

Fit a Pastas model with a nonlinear root-zone (FlexModel) recharge model to the heads; the calibrated recharge flux is aggregated to water years.
- References: Collenteur2021 (Collenteur, R. A., Bakker, M., Klammler, G., & Birk, S. (2021). Estimation of groundwater recharge from groundwater levels using nonlinear transfer function noise models and comparison to lysimeter data. Hydrology and Earth System Sciences, 25, 2931–2949.)
- Implementations: `python:pastas.RechargeModel`
- Validation sources: published: Lysimeter comparison in Collenteur et al. (2021)
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Checks
- Daily levels with few gaps; check with `qaqc.completeness`.

## Reporting
- Method, specific yield and its source, and recharge in mm yr-1 per water year.

## Pitfalls
- Specific yield is the dominant uncertainty of water-table-fluctuation recharge (`rch.wtf`); report the range it implies.

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, dataset `usgs-nwis-groundwater-daily`, dataset `usgs-groundwater-daily-area`, `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 63 analyses that take any series.
