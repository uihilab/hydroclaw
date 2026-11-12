---
name: figure.multipanel
description: Multi-panel figure comparing places on shared axes (Connectivity).
---

# Multi-panel figure comparing places on shared axes

`figure.multipanel` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,*>[$v]`
- Out `figure`: `figure<static,*>[]`

## Methods

### Multi-panel comparison (`figure.multipanel.matplotlib`)
One panel per place on shared axes and scales, each labelled with the place, so the places compare at a glance.
- Implementations: `python:matplotlib.pyplot.subplots`
- Runs: through `hydro-plot-compare` (no separate library entry)

Skills that run this capability: `hydro-plot-compare`.
