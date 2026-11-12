---
name: et.reference
description: Reference evapotranspiration from daily weather by combination equations (FAO-56, ASCE standardized, Penman) (Hydroclimatology and land–atmosphere).
---

# Reference evapotranspiration from daily weather by combination equations (FAO-56, ASCE standardized, Penman)

`et.reference` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<daily,$s>[air_temperature_max,air_temperature_min,shortwave_radiation,wind_speed]`
- Out `file`: `$k<daily,$s>[reference_evapotranspiration]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `elevation` | number |  |  |
| `wind_height` | number | `2` |  |
| `surface` | string (short, tall) | `"short"` |  |
| `humidity` | string (relative_humidity, dewpoint_temperature, vapor_pressure, tmin) | `"relative_humidity"` | Humidity column used; 'tmin' estimates vapour pressure from Tmin (FAO-56) |

## Methods

### FAO-56 Penman–Monteith grass reference ET (daily) (`et0.fao56_pm`)
Use when: Default daily ET0 for the grass reference.

Compute the slope of the vapour-pressure curve and the psychrometric constant from mean temperature and elevation; saturation vapour pressure as the mean at Tmax and Tmin; actual vapour pressure from the humidity column (or Tmin); net radiation from Rs with albedo 0.23 and the FAO-56 net longwave term; G = 0 at daily step; wind adjusted to 2 m with the logarithmic profile.
- References: Allen1998 ()
- Implementations: `python:pyet.pm_fao56`, `r:Evapotranspiration::ET.PenmanMonteith`, `python:xclim.indicators.convert.potential_evapotranspiration`, `node:hydro.analyze.hydro.ETPenmanMontheith`
- Validation sources: check_values: FAO-56 Chapter 4 worked examples (daily ET0, Example 18; monthly, Example 17); cross_implementation: pyet versus Evapotranspiration::ET.PenmanMonteith
- Runs: library script `python/et.pyet.py`, tested: 2026-11-09, through the runner: FAO-56 Example 18 (Uccle, 6 July, 50.8N, 100 m, wind at 10 m, sunshine hours); ET0 3.92 vs 3.9 mm/day published

### ASCE-EWRI standardized reference ET (ETos short, ETrs tall) (`et0.asce_standardized`)
Use when: ASCE standardized reference ET for the short (ETos) or tall alfalfa (ETrs) surface.

Apply the standardized Penman–Monteith form with daily constants for the short (grass, Cn = 900, Cd = 0.34) or tall (alfalfa, Cn = 1600, Cd = 0.38) reference; vapour pressure from dew point or RH, net radiation from Rs and clear-sky radiation per ASCE-EWRI.
- References: Allen2005asce (Allen, R. G., Walter, I. A., Elliott, R. L., Howell, T. A., Itenfisu, D., Jensen, M. E., & Snyder, R. L. (Eds.). (2005). The ASCE standardized reference evapotranspiration equation. American Society of Civil Engineers.)
- Implementations: `python:refet.Daily`, `python:pyet.pm_asce`
- Validation sources: published: USBR AgriMet daily ETo/ETr, used to validate refet (Fallon, NV, 2015); cross_implementation: refet versus pyet.pm_asce
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Penman (1948) combination equation (`et0.penman1948`)
Use when: Open-water or historical comparisons.

Combine the radiation term (Δ/(Δ+γ) · Rn) and the aerodynamic term with Penman's wind function f(u) = 2.6(1 + 0.54u2) times the vapour-pressure deficit.
- References: Penman1948 (Penman, H. L. (1948). Natural evaporation from open water, bare soil and grass. Proceedings of the Royal Society of London. Series A, 193(1032), 120–145.)
- Implementations: `python:pyet.penman`, `r:Evapotranspiration::ET.Penman`, `r:SPEI::penman`
- Validation sources: cross_implementation: pyet versus Evapotranspiration::ET.Penman
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Not in the graph yet
- One-at-a-time attribution of ET0 differences between two forcing products to each input variable (no method id proposed).

## Checks
- Convert inputs to canonical units: temperatures degC, `shortwave_radiation` MJ m-2 d-1 (W m-2 × 0.0864), `air_pressure` kPa, `wind_speed` m s-1 at 2 m; output is mm per time step.
- Wind at 10 m: u2 = u10 × 4.87 / ln(67.8 × 10 − 5.42) ≈ 0.748 u10 (FAO-56 eq. 47); from components, u10 = sqrt(u² + v²).
- Vapour pressure from specific humidity: ea = q P / (0.622 + 0.378 q), with P in kPa.
- Set `elevation` for the station or grid cell; clear-sky radiation depends on it.
- Compare with an independent ET0 product (`gridmet` or `agrimet`) through `eval.product.continuous`; negative ET0 or long runs of zero indicate an input error.

## Reporting
- Method id, reference surface (`short` or `tall`), input source and conversions, latitude and elevation, and period.
- Mean annual and monthly ET0 (mm) and agreement with the check product (bias, RMSE, KGE).

## Pitfalls
- Saturation vapour pressure from daily mean temperature alone underestimates es and ET0; use Tmax and Tmin.
- Gridded radiation and humidity carry their own biases; ET0 differences between forcing products often come from radiation and humidity, not temperature.

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, dataset `gridmet`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `drought.index.eddi` (Evaporative Demand Drought Index)
