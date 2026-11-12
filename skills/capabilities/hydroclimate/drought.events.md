---
name: drought.events
description: Drought events by run theory: onset, end, duration, severity, intensity (Hydroclimatology and land–atmosphere).
---

# Drought events by run theory: onset, end, duration, severity, intensity

`drought.events` · Hydroclimatology and land–atmosphere · Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `events<event,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number |  | Index level (e.g. -1 for SPI) or variable value |
| `threshold_quantile` | number |  | Threshold as a non-exceedance quantile (e.g. 0.2 for Q80) when threshold is omitted |
| `min_duration` | integer | `1` |  |
| `pooling` | string (none, inter_event, moving_average) | `"none"` |  |
| `inter_event_time` | integer | `0` |  |

## Methods

### Run theory on a drought index (Yevjevich) (`drought.run_theory`)
A drought run starts when the index falls below the threshold and ends when it rises above it; duration is the run length, severity the cumulative deficit below the threshold, intensity severity divided by duration; runs shorter than min_duration are discarded.
- References: Yevjevich1967 (Yevjevich, V. (1967). An objective approach to definitions and investigations of continental hydrologic droughts (Hydrology Paper No. 23). Colorado State University.); Mishra2010 (Mishra, A. K., & Singh, V. P. (2010). A review of drought concepts. Journal of Hydrology, 391(1–2), 202–216.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Threshold-level method with event pooling (`drought.threshold_level_pooled`)
Use when: Deficits of streamflow or of an index in which dependent events must be merged.

Define deficit periods below a fixed or varying threshold (e.g. the 80th-percentile exceedance level); pool dependent events separated by fewer than the inter-event time (or by moving-average smoothing); remove minor events; report onset, end, duration, deficit volume and intensity.
- References: Fleig2006 (Fleig, A. K., Tallaksen, L. M., Hisdal, H., & Demuth, S. (2006). A global evaluation of streamflow drought characteristics. Hydrology and Earth System Sciences, 10(4), 535–552.)
- Implementations: `r:lfstat::find_droughts`
- Validation sources: package_tests: lfstat examples for find_droughts and pool_ic
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Event table: onset, end, duration (months), severity (cumulative deficit), intensity and minimum value, with the threshold (e.g. −1.0).
