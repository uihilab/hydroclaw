---
name: figure.comparison
description: Scatter or 1:1 comparison of two estimates with metrics (Connectivity).
---

# Scatter or 1:1 comparison of two estimates with metrics

`figure.comparison` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- In `other`: `$k<*,$s>[$v]`
- Out `figure`: `figure<static,$s>[]`

## Methods

### 1:1 comparison (`figure.comparison.matplotlib`)
Scatter of the two estimates with the 1:1 line and annotated bias, RMSE and correlation.
- References: Hunter2007 ()
- Implementations: `python:matplotlib.pyplot.scatter`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
