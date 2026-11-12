---
name: stats.normality
description: Normality test (Connectivity).
---

# Normality test

`stats.normality` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Methods

### Shapiro–Wilk test (`normality.shapiro`)
Shapiro–Wilk W statistic and p-value on the non-missing values.
- References: ShapiroWilk1965 (Shapiro, S. S., & Wilk, M. B. (1965). An analysis of variance test for normality (complete samples). Biometrika, 52(3–4), 591–611.)
- Implementations: `python:scipy.stats.shapiro`, `r:stats::shapiro.test`
- Validation sources: cross_implementation: scipy versus R stats::shapiro.test
- Runs: package call `scipy.stats.shapiro`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020
