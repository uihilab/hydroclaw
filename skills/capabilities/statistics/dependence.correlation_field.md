---
name: dependence.correlation_field
description: Correlation map between a gridded field and a series (index) (Statistics).
---

# Correlation map between a gridded field and a series (index)

`dependence.correlation_field` · Statistics · Correlation, lagged and causal dependence, copulas. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `other`: `series<$t,*>[$w]`
- Out `path`: `grid<static,grid>[$v,$w]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (pearson, spearman) | `"pearson"` |  |
| `lag` | integer | `0` |  |

## Methods

### Pointwise Pearson correlation map with p-values (`corrfield.pearson`)
Align the field and the series in time (shifting by the requested lag); compute the Pearson correlation and its two-sided p-value at every grid cell; p-values are carried for field-significance testing.
- References: Pearson1895 (Pearson, K. (1895). Note on regression and inheritance in the case of two parents. Proceedings of the Royal Society of London, 58, 240–242.)
- Implementations: `python:xskillscore.pearson_r`, `python:xarray.corr`
- Validation sources: cross_implementation: xskillscore pearson_r versus xarray.corr and scipy pearsonr at sample cells
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`
