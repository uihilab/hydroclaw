---
name: climate.heatwave
description: Heat-wave events and annual heat-wave indices (number, frequency, duration, magnitude, amplitude) (Hydroclimatology and land–atmosphere).
---

# Heat-wave events and annual heat-wave indices (number, frequency, duration, magnitude, amplitude)

`climate.heatwave` · Hydroclimatology and land–atmosphere · ETCCDI climate-extreme indices, heat waves and compound hot–dry events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[air_temperature_max,air_temperature_min]`
- Out `file`: `series<{freq},$s>[climate_extreme_index]:index`
- Out `events`: `events<event,$s>[air_temperature_max,air_temperature_min]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `freq` | string (annual, seasonal) | `"annual"` |  |
| `base_start` | string | `"1961"` |  |
| `base_end` | string | `"1990"` |  |
| `min_duration` | integer | `3` |  |
| `thresh_tasmax` | number |  | Fixed Tmax threshold (degC) for threshold methods |
| `thresh_tasmin` | number |  | Fixed Tmin threshold (degC) for threshold methods |

## Methods

### Heat waves as runs with both Tmin and Tmax above thresholds (`heatwave.joint_threshold`)
A heat wave is a run of at least min_duration days on which both Tmin and Tmax exceed their thresholds (fixed values or base-period percentiles); report the number of events, the longest event and the total heat-wave days per period.
- References: Robinson2001 (Robinson, P. J. (2001). On the definition of a heat wave. Journal of Applied Meteorology, 40(4), 762–775.); Bourgault2023 (Bourgault, P., Huard, D., Smith, T. J., Logan, T., Aoun, A., Lavoie, J., et al. (2023). xclim: xarray-based climate data analytics. Journal of Open Source Software, 8(85), 5415.)
- Implementations: `python:xclim.indicators.atmos.heat_wave_frequency`
- Validation sources: package_tests: xclim heat-wave indicator tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Excess Heat Factor heat waves with Perkins–Alexander metrics (`heatwave.ehf`)
Daily mean temperature is (Tmax + Tmin)/2; the significance index is the 3-day mean minus the base-period 95th percentile and the acclimatization index is the 3-day mean minus the preceding 30-day mean; EHF is the significance index times max(1, acclimatization index) when positive; heat waves are runs of at least 3 days with positive EHF; report HWN, HWF, HWD, HWM and HWA per season.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Nairn2015 (Nairn, J. R., & Fawcett, R. J. B. (2015). The excess heat factor: A metric for heatwave intensity and its use in classifying heatwave severity. International Journal of Environmental Research and Public Health, 12(1), 227–253.); Perkins2013 (Perkins, S. E., & Alexander, L. V. (2013). On the measurement of heat waves. Journal of Climate, 26(13), 4500–4517.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Percentile-climatology events (Hobday hierarchical definition) (`heatwave.hobday`)
Compute a day-of-year climatology and 90th-percentile threshold over the base period with an 11-day window and 31-day smoothing; an event is a run of at least min_duration days above the threshold, joining runs separated by two days or less; report duration, mean and maximum intensity and cumulative intensity.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Hobday2016 (Hobday, A. J., Alexander, L. V., Perkins, S. E., Smale, D. A., Straub, S. C., Oliver, E. C. J., et al. (2016). A hierarchical approach to defining marine heatwaves. Progress in Oceanography, 141, 227–238.); Schlegel2018 (Schlegel, R. W., & Smit, A. J. (2018). heatwaveR: A central algorithm for the detection of heatwaves and cold-spells. Journal of Open Source Software, 3(27), 821.)
- Implementations: `r:heatwaveR::detect_event`
- Validation sources: package_tests: heatwaveR tests against the original marineHeatWaves Python code
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `camels-us-forcing-daymet`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `et.reference.temperature` (Reference or potential evapotranspiration from temperature only (Hargreaves, Thornthwaite, Hamon, Oudin))
- Also accepted by 62 analyses that take any series.
