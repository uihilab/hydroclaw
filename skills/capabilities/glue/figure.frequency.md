---
name: figure.frequency
description: Frequency curve with confidence limits and plotted sample (Connectivity).
---

# Frequency curve with confidence limits and plotted sample

`figure.frequency` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `table_file`: `table<static,$s>[$v]:return_levels`
- In `ams_file`: `series<*,$s>[$v] (optional)`
- Out `figure`: `figure<static,$s>[]`

## Methods

### Frequency curve on probability axes (`figure.frequency.matplotlib`)
Fitted quantiles with confidence limits against exceedance probability on a normal-probability axis; sample plotted at Weibull positions.
- References: Hunter2007 ()
- Implementations: `python:matplotlib.pyplot.plot`
- Runs: through `hydro-plot-frequency` (no separate library entry)

Skills that run this capability: `hydro-plot-frequency`.
