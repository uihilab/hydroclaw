---
name: hydro-et-estimation
description: Use when a study needs reference, potential, or actual evapotranspiration; covers FAO-56 and simpler methods, input conversions, and checks.
---

# Evapotranspiration

## Tools
- Capabilities: `et.reference` (combination equations), `et.reference.radiation`, `et.reference.temperature`, `et.actual.complementary`, `et.actual.flux`, `et.flux.energy_closure`.
- `et.reference` params: `latitude`, `elevation`, `wind_height` (default 2), `surface` (`short` | `tall`), `humidity` (`relative_humidity` | `dewpoint_temperature` | `vapor_pressure` | `tmin`).
- Catalog methods for `run_method`: `py-pyet` (about 20 methods), `js-hydrolang-hydro`. R implementations come from `Evapotranspiration`, `SPEI`, and `bigleaf` via the graph methods.
- Sequence: `find_tools "reference evapotranspiration"` → `plan_study` with goal `et.reference` (or a downstream goal such as `drought.index.spei` or `balance.catchment`) → `run_plan`.
- Datasets that already carry reference ET: `gridmet`, `agrimet`, `open-meteo-archive` (skill `hydro-open-meteo-fetch`). Use them as a check or when inputs are missing.

## Choosing a method
| Method id | Inputs | When to use | References |
|---|---|---|---|
| `et0.fao56_pm` | Tmax, Tmin, Rs, u2, humidity | Default daily ET0, grass reference | Allen1998 |
| `et0.asce_standardized` | as above | ASCE ETos (short) or ETrs (tall, alfalfa) | Allen2005asce |
| `et0.penman1948` | as above | Open-water or historical comparisons | Penman1948 |
| `et.priestley_taylor`, `et.abtew` | Tmax, Tmin, Rs | Humid sites, no wind or humidity | PriestleyTaylor1972, Abtew1996 |
| `pet.hargreaves` | Tmax, Tmin, latitude | Radiation and wind missing; SPEI inputs | HargreavesSamani1985, Allen1998 |
| `pet.thornthwaite` | monthly mean T | Monthly only, long historical records | Thornthwaite1948 |
| `pet.hamon`, `pet.oudin` | T, latitude | Rainfall-runoff model forcing | Hamon1961, Oudin2005 |
| `aet.advection_aridity`, `aet.morton_crae`, `aet.szilagyi_jozsa` | routine weather | Actual ET by the complementary relationship | BrutsaertStricker1979, Morton1983, SzilagyiJozsa2008, Guo2016 |
| `aet.flux_le` | flux-tower LE | Actual ET from eddy covariance | Knauer2018, Pastorello2020 |

## Data and checks
- Canonical inputs: temperatures degC; `shortwave_radiation` MJ m-2 d-1 (W m-2 × 0.0864); `air_pressure` kPa; `wind_speed` m s-1 at 2 m; output mm per time step.
- Wind at 10 m: u2 = u10 × 4.87 / ln(67.8 × 10 − 5.42) ≈ 0.748 u10 (FAO-56 eq. 47). From components, u10 = sqrt(u² + v²).
- Vapour pressure from specific humidity: ea = q P / (0.622 + 0.378 q), with P in kPa.
- FAO-56 computes es as the mean of es(Tmax) and es(Tmin). Daily mean temperature alone underestimates es and ET0.
- Clear-sky radiation needs station or cell `elevation`; net longwave uses Tmax, Tmin, ea, and Rs/Rso. Soil heat flux is taken as zero at daily steps.
- Check against an independent ET0 product (`gridmet` or `agrimet`) with `eval.product.continuous`; negative ET0 or long runs of zero mean an input error.
- Flux towers: `energy_balance_closed` is tested by `et.flux.energy_closure` (method `ebc.ols_ebr`, Wilson2002); report the closure ratio.

## Reporting
- Method id, reference surface (short or tall), input source and conversions, latitude and elevation, period.
- Mean annual and monthly ET0 (mm), and agreement with the check product (bias, RMSE, KGE).
- Methods text comes from the run record; cite the method references above.

## Pitfalls
- Reference ET (ET0, ETr), potential ET, and actual ET are different quantities. Name which one feeds SPEI, Budyko (`balance.budyko`), or the water balance.
- AORC daily output has mean temperature only. Compute Tmax and Tmin from hourly data or use NLDAS-3 daily `Tair_min`/`Tair_max` before `et0.fao56_pm`.
- Hargreaves overestimates in humid regions and underestimates under strong advection; say so when it substitutes for FAO-56.
- Thornthwaite is monthly and temperature-only; it underestimates in arid climates and should not be mixed with daily methods.
- Gridded radiation and humidity carry their own biases; differences between forcing products often come from radiation and humidity, not temperature.

No tool yet: one-at-a-time attribution of ET0 differences between two forcing products to each input variable, and `aet.flux_bowen_closure` (Twine2000; no implementation). Follow step 4 of CLAUDE.md (`register_source` or `run_method` with `py-pyet`), not hand-written code.
