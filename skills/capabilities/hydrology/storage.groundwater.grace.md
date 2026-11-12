---
name: storage.groundwater.grace
description: Groundwater storage anomaly from GRACE TWS minus soil-water and snow storage (Land hydrology).
---

# Groundwater storage anomaly from GRACE TWS minus soil-water and snow storage

`storage.groundwater.grace` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[terrestrial_water_storage]`
- In `components`: `series<monthly,$s>[soil_water_storage]`
- In `snow`: `series<monthly,$s>[snow_water_equivalent] (optional)`
- Out `file`: `series<monthly,$s>[groundwater_storage]:anomaly`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base_start` | string | `"2004-01"` |  |
| `base_end` | string | `"2009-12"` |  |

## Methods

### GRACE groundwater storage by subtraction of modelled soil water and snow (`gws.grace_minus_lsm`)
Express basin-mean soil-water and snow storage as anomalies over the GRACE base period; subtract them from the GRACE TWS anomaly to obtain the groundwater storage anomaly; propagate uncertainty as the root sum of squares.
- References: Rodell2009 (Rodell, M., Velicogna, I., & Famiglietti, J. S. (2009). Satellite-based estimates of groundwater depletion in India. Nature, 460, 999–1002.); Rodell2004 (Rodell, M., Houser, P. R., Jambor, U., Gottschalck, J., Mitchell, K., Meng, C.-J., et al. (2004). The Global Land Data Assimilation System. Bulletin of the American Meteorological Society, 85(3), 381–394.)
- Implementations: `python:pandas.DataFrame.sub`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 62 analyses that take any series.
