---
name: ocean.steric_sea_level
description: Steric sea level (with thermosteric and halosteric parts) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Steric sea level (with thermosteric and halosteric parts)

`ocean.steric_sea_level` · Physical oceanography, coastal hydrodynamics and sea level · Vertical profiles: mixed layer, heat content, steric height. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `profile<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure]`
- In `reference`: `profile<*,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure]:climatology (optional)`
- Out `file`: `series<$t,$s>[steric_sea_level]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `reference_pressure_dbar` | number | `2000` |  |

## Methods

### Steric height from dynamic height anomaly (`steric.dynamic_height`)
Use when: Total steric height.

Compute Absolute Salinity and Conservative Temperature; integrate specific-volume anomaly from the reference pressure to the surface to obtain the dynamic height anomaly; steric height is that anomaly divided by gravity, expressed as an anomaly from a reference period or climatology.
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.); Gregory2019 (Gregory, J. M., Griffies, S. M., Hughes, C. W., Lowe, J. A., Church, J. A., Fukumori, I., … van de Wal, R. S. W. (2019). Concepts and terminology for sea level: Mean, variability and change, both local and global. Surveys in Geophysics, 40(6), 1251–1289.)
- Implementations: `python:gsw.geo_strf_dyn_height`, `r:gsw::gsw_geo_strf_dyn_height`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels with reference_pressure_dbar 0; dynamic height anomaly within 0.17% (0.009 m2/s2, under 1 mm steric height). GSW-Python 3.6 interpolates with PCHIP (max_dp 1 dbar); the v3.0 MATLAB check values predate that scheme, so the case tolerance of 1e-4 m2/s2 is not met

### Thermosteric and halosteric decomposition (`steric.thermo_halo`)
Use when: Splitting steric change into thermosteric and halosteric parts.

Integrate specific-volume changes over depth relative to a reference state, varying temperature alone (thermosteric) and salinity alone (halosteric); the total steric change is their sum plus a small nonlinear residual.
- References: Gregory2019 (Gregory, J. M., Griffies, S. M., Hughes, C. W., Lowe, J. A., Church, J. A., Fukumori, I., … van de Wal, R. S. W. (2019). Concepts and terminology for sea level: Mean, variability and change, both local and global. Surveys in Geophysics, 40(6), 1251–1289.); Levitus2012 (Levitus, S., Antonov, J. I., Boyer, T. P., Baranova, O. K., Garcia, H. E., Locarnini, R. A., Mishonov, A. V., Reagan, J. R., Seidov, D., Yarosh, E. S., & Zweng, M. M. (2012). World ocean heat content and thermosteric sea level change (0–2000 m), 1955–2010. Geophysical Research Letters, 39, L10603.)
- Implementations: `python:gsw.specvol`
- Validation sources: published: NOAA NCEI thermosteric sea level change (0-700 m, 0-2000 m)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Steric reference period.

## Where its data come from and go
- Fed by: dataset `argo-profiles`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 62 analyses that take any series.
