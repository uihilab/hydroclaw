---
name: figure.timeseries
description: Time-series figure (Connectivity).
---

# Time-series figure

`figure.timeseries` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `files`: `series<*,*>[$v]`
- Out `figure`: `figure<static,*>[]`

## Methods
`hydro-plot-timeseries` draws hydrographs with threshold lines and dual-axis line plots; precipitation on an inverted right axis, SPI or SPEI bars coloured by sign or class (`DROUGHT_CLASS_COLORS`), and flow-duration curves on a log y-axis need `run_method` code with `figure.timeseries.matplotlib`.

### Time-series plot (HydroClaw style) (`figure.timeseries.matplotlib`)
Line plot of each series against date with labelled axes and units.
- References: Hunter2007 ()
- Implementations: `python:matplotlib.pyplot.plot`
- Runs: through `hydro-plot-timeseries` (no separate library entry)

Skills that run this capability: `hydro-plot-timeseries`.

## Checks
- Each series file has one ISO 8601 date column.
- Every axis label carries units, and the time step is stated (daily mean, monthly total).
- Aggregate long daily records with `transform.resample` before plotting decades.

## Reporting
- Caption: variables and units, site or domain, period, datasets, aggregation, and what the threshold lines mean.
- Smoothing (rolling means) is stated with its window in the caption.

## Pitfalls
- Lines drawn across gaps imply data that do not exist; leave gaps as breaks and report missing fractions.
- Log axes cannot show zero flow; note the number of zero days on a flow-duration curve instead of dropping them silently.
- Dual axes invite false visual correlation; use them only for precipitation and flow, and label both axes.
- Mixed units (ft³ s-1 from `hydro-fetch-usgs` and m³ s-1 elsewhere) on one axis are wrong; convert first.
