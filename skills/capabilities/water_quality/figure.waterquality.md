---
name: figure.waterquality
description: Water-quality figures: WRTDS concentration surface contours, concentration versus discharge (Water quality).
---

# Water-quality figures: WRTDS concentration surface contours, concentration versus discharge

`figure.waterquality` · Water quality · Water-quality figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `figure`: `figure<static,$s>[]`

## Methods

### WRTDS concentration surface contour plot (`wq.fig.wrtds_contours`)
Contour the fitted WRTDS concentration surface against time and discharge, with the 5th and 95th percentile discharge lines.
- References: HirschDeCicco2015 ()
- Implementations: `r:EGRET::plotContours`
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate 1991-2020

### Concentration versus discharge scatter (`wq.fig.conc_q`)
Plot sampled concentration against daily discharge on log axes, censored values marked.
- References: HirschDeCicco2015 ()
- Implementations: `r:EGRET::plotConcQ`
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate 1991-2020

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 20 analyses that take any series.
