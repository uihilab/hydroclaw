---
name: sst.marine_heatwaves
description: Marine heatwave detection and metrics (Physical oceanography, coastal hydrodynamics and sea level).
---

# Marine heatwave detection and metrics

`sst.marine_heatwaves` · Physical oceanography, coastal hydrodynamics and sea level · Sea-surface temperature event products. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[sea_surface_temperature]`
- Out `events`: `events<event,$s>[sea_surface_temperature]`
- Out `climatology`: `series<daily,$s>[sea_surface_temperature]:climatology`
- Out `annual`: `series<annual,$s>[count]:counts`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base_start` | string | `"1991-01-01"` |  |
| `base_end` | string | `"2020-12-31"` |  |
| `percentile` | number | `90` |  |
| `min_duration` | integer | `5` |  |
| `max_gap` | integer | `2` |  |
| `window_half_width` | integer | `5` |  |
| `smooth_width` | integer | `31` |  |

## Methods

### Hobday et al. (2016) marine heatwave definition (`mhw.hobday2016`)
Use when: Events and annual counts.

Compute a day-of-year climatology and 90th-percentile threshold over the base period using an 11-day window and 31-day smoothing; a marine heatwave is at least 5 consecutive days above the threshold, joining events separated by 2 days or less; report duration and mean, maximum and cumulative intensity per event and counts per year.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Hobday2016 (Hobday, A. J., Alexander, L. V., Perkins, S. E., Smale, D. A., Straub, S. C., Oliver, E. C. J., et al. (2016). A hierarchical approach to defining marine heatwaves. Progress in Oceanography, 141, 227–238.); Schlegel2018heatwaveR (Schlegel, R. W., & Smit, A. J. (2018). heatwaveR: A central algorithm for the detection of heatwaves and cold-spells. Journal of Open Source Software, 3(27), 821.)
- Implementations: `r:heatwaveR::ts2clm`, `r:heatwaveR::detect_event`
- Validation sources: package_tests: heatwaveR tests and vignettes (agreement with the Python marineHeatWaves reference code on the built-in sst_WA series)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Hobday et al. (2018) heatwave categories (`mhw.hobday2018_categories`)
Use when: Categories I–IV by peak intensity.

Detect events as in Hobday et al. (2016); classify each by peak intensity in multiples of the threshold-minus-climatology difference: I moderate (1-2), II strong (2-3), III severe (3-4), IV extreme (4 or more).
- References: Hobday2018 (Hobday, A. J., Oliver, E. C. J., Sen Gupta, A., Benthuysen, J. A., Burrows, M. T., Donat, M. G., Holbrook, N. J., Moore, P. J., Thomsen, M. S., Wernberg, T., & Smale, D. A. (2018). Categorizing and naming marine heatwaves. Oceanography, 31(2), 162–173.); Schlegel2018heatwaveR (Schlegel, R. W., & Smit, A. J. (2018). heatwaveR: A central algorithm for the detection of heatwaves and cold-spells. Journal of Open Source Software, 3(27), 821.)
- Implementations: `r:heatwaveR::category`
- Validation sources: package_tests: heatwaveR category() examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Base period, percentile, minimum duration and gap rule.

## Pitfalls
- A fixed base period under warming increases heatwave counts over time; state the base period with every count.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 65 analyses that take any series.
