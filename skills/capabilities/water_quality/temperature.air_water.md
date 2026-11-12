---
name: temperature.air_water
description: Stream temperature from air temperature (regression and thermal sensitivity) (Water quality).
---

# Stream temperature from air temperature (regression and thermal sensitivity)

`temperature.air_water` · Water quality · Stream temperature and air-water relations. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[water_temperature]`
- In `air`: `series<$t,$s>[air_temperature]`
- In `flow`: `series<$t,$s>[discharge] (optional)`
- Out `file`: `table<static,$s>[water_temperature]:parameters`
- Out `prediction`: `series<$t,$s>[water_temperature]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `aggregate` | string (daily, weekly) | `"weekly"` |  |
| `exclude_below_c` | number | `0` | Exclude ice-affected periods with air temperature below this value (linear fits) |

## Methods

### Linear air-water temperature regression (thermal sensitivity) (`wq.temp.linear`)
Use when: Thermal sensitivity.

Aggregate both series to weekly (or daily) means, exclude periods with air temperature below the ice threshold, and regress water temperature on air temperature by least squares; the slope is the thermal sensitivity.
- References: StefanPreudhomme1993 (Stefan, H. G., & Preud'homme, E. B. (1993). Stream temperature estimation from air temperature. Water Resources Bulletin, 29(1), 27-45.); Kelleher2012 (Kelleher, C., Wagener, T., Gooseff, M., McGlynn, B., McGuire, K., & Marshall, L. (2012). Investigating controls on the thermal sensitivity of Pennsylvania streams. Hydrological Processes, 26(5), 771-785.)
- Implementations: `python:statsmodels.formula.api.ols`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Logistic (Mohseni) air-water temperature model (`wq.temp.logistic`)
Use when: Water temperature flattens in warm weeks (Mohseni curve).

Fit weekly water temperature as mu + (alpha - mu) / (1 + exp(gamma (beta - air temperature))) by nonlinear least squares, optionally separately for rising and falling limbs of the annual cycle; report alpha (upper bound), mu (lower bound), beta (inflection) and gamma.
- References: Mohseni1998 (Mohseni, O., Stefan, H. G., & Erickson, T. R. (1998). A nonlinear regression model for weekly stream temperatures. Water Resources Research, 34(10), 2685-2692.)
- Implementations: `python:scipy.optimize.curve_fit`, `r:stats::nls`
- Validation sources: cross_implementation: scipy curve_fit versus R stats::nls
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### air2stream hybrid model (air temperature and discharge) (`wq.temp.air2stream`)
Integrate a lumped heat-budget equation for water temperature driven by air temperature and discharge (relative to its mean), with up to eight parameters calibrated by particle-swarm optimization.
- References: Toffolon2015 (Toffolon, M., & Piccolroaz, S. (2015). A hybrid model for river water temperature as a function of air temperature and discharge. Environmental Research Letters, 10(11), 114011.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 20 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `nclimdiv`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `ameriflux-base`, dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-peaks`, dataset `usgs-nwis-field-measurements`, dataset `camels-us-streamflow`, dataset `nrcs-snotel-daily`, dataset `grdc-daily`, dataset `ndbc-stdmet`, dataset `usgs-continuous-wq`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `frequency.flood.low_outliers` (Potentially influential low floods (low-outlier test)), `lowflow.statistics` (Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)), `baseflow.separation` (Baseflow separation and BFI), `rating.curve.apply` (Discharge from stage through a rating curve), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `routing.channel` (Channel flood routing of an inflow hydrograph), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `waterquality.do_saturation` (Dissolved-oxygen saturation concentration from water temperature, pressure and salinity)
- Also accepted by 64 analyses that take any series.
