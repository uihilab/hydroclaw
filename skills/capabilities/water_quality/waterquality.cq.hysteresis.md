---
name: waterquality.cq.hysteresis
description: Storm-event concentration-discharge hysteresis indices (Water quality).
---

# Storm-event concentration-discharge hysteresis indices

`waterquality.cq.hysteresis` · Water quality · Concentration-discharge relationships and storm hysteresis. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<subdaily,$s>[$v]`
- In `flow`: `series<subdaily,$s>[discharge]`
- In `events`: `events<event,$s>[discharge] (optional)`
- Out `file`: `events<event,$s>[$v]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `intervals` | integer | `50` | Number of normalized-discharge intervals |
| `min_event_rise` | number |  | Minimum discharge rise defining an event when events are not given |

## Methods

### Hysteresis index of Lloyd et al. (normalized, interval-based) (`wq.hyst.lloyd`)
Normalize event discharge and concentration to 0-1 by their event minima and maxima; at fixed percentiles of normalized discharge, interpolate concentration on the rising and falling limbs; HI is the mean of rising-minus-falling differences (positive clockwise, negative anticlockwise).
- References: Lloyd2016 (Lloyd, C. E. M., Freer, J. E., Johnes, P. J., & Collins, A. L. (2016). Using hysteresis analysis of high-resolution water quality monitoring data, including uncertainty, to infer controls on nutrient and sediment transfer in catchments. Science of the Total Environment, 543, 388-404.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### h-index of Zuecco et al. (area between limbs) (`wq.hyst.zuecco`)
Normalize discharge and concentration per event; integrate the difference between rising- and falling-limb curves over normalized discharge to obtain the signed area, the h-index, and classify the loop type.
- References: Zuecco2016 (Zuecco, G., Penna, D., Borga, M., & van Meerveld, H. J. (2016). A versatile index to characterize hysteresis between hydrological variables at the runoff event timescale. Hydrological Processes, 30(9), 1449-1466.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Hysteresis and flushing indices of Vaughan et al. (`wq.hyst.vaughan`)
Compute the Lloyd-type hysteresis index at normalized-discharge intervals and the flushing index as the normalized concentration at peak discharge minus that at the start of the event.
- References: Vaughan2017 (Vaughan, M. C. H., Bowden, W. B., Shanley, J. B., Vermilyea, A., Sleeper, R., Gold, A. J., Pradhanang, S. M., Inamdar, S. P., Levia, D. F., Andres, A. S., Birgand, F., & Schroth, A. W. (2017). High-frequency dissolved organic carbon and nitrate measurements reveal differences in storm hysteresis and loading in relation to land cover and seasonality. Water Resources Research, 53(7), 5345-5363.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`

## Pitfalls
- Daily-mean discharge hides storm hysteresis; C-Q loops need subdaily pairs.

## Where its data come from and go
- Fed by: `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.anomaly`
- Also accepted by 19 analyses that take any series.
