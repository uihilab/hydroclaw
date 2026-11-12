---
name: recession.analysis
description: Recession analysis (recession constant, -dQ/dt = aQ^b, master recession curve) (Land hydrology).
---

# Recession analysis (recession constant, -dQ/dt = aQ^b, master recession curve)

`recession.analysis` · Land hydrology · Baseflow separation, recession analysis and event separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `min_length_days` | integer | `5` |  |
| `exclude_after_peak_days` | integer | `2` |  |
| `fit` | string (lower_envelope, median, ols) | `"lower_envelope"` |  |

## Methods

### Brutsaert-Nieber recession analysis (-dQ/dt versus Q) (`rec.brutsaert_nieber`)
Select recession days (dQ/dt < 0 for at least min_length_days, excluding days after peaks and after rain); compute -dQ/dt and Q at mid-steps; fit log(-dQ/dt) = log a + b log Q to the lower envelope (or median or OLS) of the point cloud.
- References: BrutsaertNieber1977 (Brutsaert, W., & Nieber, J. L. (1977). Regionalized drought flow hydrographs from a mature glaciated plateau. Water Resources Research, 13(3), 637–643.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Master recession curve and recession constant (`rec.master_curve`)
Use when: A recession constant k is needed.

Extract recession segments above a minimum length; build a master recession curve by matching strips (or segment-wise exponential fits); report the recession constant k of Q(t) = Q0 exp(-t/k).
- References: Tallaksen1995 (Tallaksen, L. M. (1995). A review of baseflow recession analysis. Journal of Hydrology, 165, 349–370.); Gnann2021 (Gnann, S. J., Coxon, G., Woods, R. A., Howden, N. J. K., & McMillan, H. K. (2021). TOSSH: A toolbox for streamflow signatures in hydrology. Environmental Modelling & Software, 138, 104983.)
- Implementations: `r:lfstat::recession`, `python:hydrosignatures.baseflow_recession`
- Validation sources: cross_implementation: lfstat::recession versus hydrosignatures (TOSSH port)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Master recession curve of groundwater levels (for the water-table-fluctuation method) (`rec.groundwater_mrc`)
Identify falling-head periods; regress the rate of decline on head; the fitted relation predicts the antecedent recession used to measure rises in the water-table-fluctuation method.
- References: HeppnerNimmo2005 (Heppner, C. S., & Nimmo, J. R. (2005). A computer program for predicting recharge with a master recession curve. U.S. Geological Survey Scientific Investigations Report 2005-5172.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Pitfalls
- Zero-flow days break log transforms and recession fits; report the zero-flow fraction for intermittent streams.
