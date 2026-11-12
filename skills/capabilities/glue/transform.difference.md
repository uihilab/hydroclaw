---
name: transform.difference
description: Residual: observed minus predicted (Connectivity).
---

# Residual: observed minus predicted

`transform.difference` · Connectivity · Temporal aggregation, windows and alignment. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `prediction`: `series<$t,$s>[$v]:prediction`
- Out `file`: `series<$t,$s>[$v]:residual`

## Methods

### Observed minus predicted on common times (`difference.pandas`)
Align both series on time, subtract the prediction from the observation.
- Implementations: `python:pandas.Series.sub`
- Runs: package call `pandas.Series.sub`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs area-scaled 01668000 monthly flow
