---
name: stats.field_significance
description: Field significance of many local tests (false discovery rate) (Statistics).
---

# Field significance of many local tests (false discovery rate)

`stats.field_significance` · Statistics · Hypothesis tests: two-sample, unit root, field significance, quantile regression. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<static,$s>[$v]`
- Out `file`: `$k<static,$s>[$v]:mask`
- Out `summary`: `table<static,region>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `alpha_global` | number | `0.05` |  |
| `p_col` | string | `"p_value"` |  |
| `method` | string (fdr_bh, wilks2016, livezey_chen) | `"wilks2016"` |  |

## Methods

### Benjamini-Hochberg false discovery rate (`fdr.benjamini_hochberg`)
Sort the N local p-values; find the largest k with p(k) <= (k/N)·q; declare the k smallest locally significant, controlling the expected proportion of false discoveries at q.
- References: BenjaminiHochberg1995 (Benjamini, Y., & Hochberg, Y. (1995). Controlling the false discovery rate: A practical and powerful approach to multiple testing. Journal of the Royal Statistical Society: Series B (Methodological), 57(1), 289–300.)
- Implementations: `python:statsmodels.stats.multitest.multipletests`, `python:scipy.stats.false_discovery_control`, `r:stats::p.adjust`
- Validation sources: cross_implementation: statsmodels fdr_bh versus R p.adjust(method='BH')
- Runs: package call `scipy.stats.false_discovery_control`, tested: 2026-11-08, generic caller through the runner: Mann-Kendall p-values of 12 calendar-month flow series, USGS 01646500 1991-2020

### Field significance by FDR with alpha_FDR = 2·alpha_global (Wilks) (`fdr.wilks2016`)
Apply the Benjamini-Hochberg procedure with control level alpha_FDR = 2·alpha_global, which yields global (field) significance at about alpha_global for moderate to strong spatial correlation; the field is significant when at least one local test survives, and only surviving cells are stippled.
- References: Wilks2016 (Wilks, D. S. (2016). "The stippling shows statistically significant grid points": How research results are routinely overstated and overinterpreted, and what to do about it. Bulletin of the American Meteorological Society, 97(12), 2263–2273.); Wilks2006 (Wilks, D. S. (2006). On "field significance" and the false discovery rate. Journal of Applied Meteorology and Climatology, 45(9), 1181–1189.); BenjaminiHochberg1995 (Benjamini, Y., & Hochberg, Y. (1995). Controlling the false discovery rate: A practical and powerful approach to multiple testing. Journal of the Royal Statistical Society: Series B (Methodological), 57(1), 289–300.)
- Implementations: `python:statsmodels.stats.multitest.multipletests`, `r:stats::p.adjust`
- Validation sources: cross_implementation: statsmodels versus R p.adjust at alpha_FDR = 2·alpha_global
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Field significance by Monte Carlo counting (Livezey and Chen) (`field.livezey_chen`)
Count locally significant cells; repeat the local tests many times against randomized predictors (e.g. random series or shuffled time blocks) that preserve the spatial correlation of the field; the field is significant when the observed count exceeds the (1 - alpha_global) quantile of the simulated counts.
- References: LivezeyChen1983 (Livezey, R. E., & Chen, W. Y. (1983). Statistical field significance and its determination by Monte Carlo techniques. Monthly Weather Review, 111(1), 46–59.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Report the number of locally significant sites or cells before and after FDR control, and a map or table of the local statistic (e.g. trend slope, bias, correlation) with the surviving cells marked.
