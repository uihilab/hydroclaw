---
name: balance.budyko
description: Budyko analysis: aridity and evaporative indices with a fitted curve parameter (Land hydrology).
---

# Budyko analysis: aridity and evaporative indices with a fitted curve parameter

`balance.budyko` · Land hydrology · Catchment water balance, Budyko analysis and elasticity. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<annual,$s>[precipitation,evapotranspiration]`
- In `pet`: `series<*,*>[reference_evapotranspiration]`
- Out `file`: `table<static,$s>[evapotranspiration]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `period` | string[] |  |  |

## Methods

### Fu-type Budyko curve (Zhang et al. parameter omega) (`budyko.fu_zhang`)
Compute long-term aridity index PET/P and evaporative index ET/P; solve for omega in ET/P = 1 + PET/P - (1 + (PET/P)^omega)^(1/omega); report omega and the deviation of the basin from the curve.
- References: Zhang2004 (Zhang, L., Hickel, K., Dawes, W. R., Chiew, F. H. S., Western, A. W., & Briggs, P. R. (2004). A rational function approach for estimating mean annual evapotranspiration. Water Resources Research, 40, W02502.)
- Implementations: `python:scipy.optimize.brentq`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Choudhury-Yang Budyko curve (parameter n) (`budyko.choudhury_yang`)
Solve for n in ET = P PET / (P^n + PET^n)^(1/n) from long-term means; report n and the evaporative and aridity indices.
- References: Yang2008 (Yang, H., Yang, D., Lei, Z., & Sun, F. (2008). New analytical derivation of the mean annual water-energy balance equation. Water Resources Research, 44, W03410.)
- Implementations: `python:scipy.optimize.brentq`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, `balance.catchment` (Catchment water balance)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
