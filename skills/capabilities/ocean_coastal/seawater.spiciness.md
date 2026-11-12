---
name: seawater.spiciness
description: Spiciness (water-mass variable orthogonal to density) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Spiciness (water-mass variable orthogonal to density)

`seawater.spiciness` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[sea_water_spiciness,sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`

## Methods

### TEOS-10 spiciness0 (`spice.mcdougall_krzysik`)
Use when: Default for separating water masses at equal density.

Compute Absolute Salinity and Conservative Temperature and evaluate spiciness referenced to 0 dbar, defined to be orthogonal to potential density in the SA-CT plane.
- References: McDougallKrzysik2015 (McDougall, T. J., & Krzysik, O. A. (2015). Spiciness. Journal of Marine Research, 73(5), 141–152.)
- Implementations: `python:gsw.spiciness0`, `r:gsw::gsw_spiciness0`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; spiciness0 within 4e-13 kg/m3

### Flament (2002) spice (`spice.flament`)
Use when: Comparison with older studies that used Flament spice.

Evaluate Flament's polynomial spice in potential temperature and practical salinity.
- References: Flament2002 (Flament, P. (2002). A state variable for characterizing water masses and their diffusive stability: Spiciness. Progress in Oceanography, 54(1–4), 493–501.)
- Implementations: `r:oce::swSpice`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.sound_speed` (Speed of sound in sea water)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
- Feeds: `seawater.absolute_salinity` (Absolute salinity from practical salinity), `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.buoyancy_frequency` (Squared buoyancy (Brunt-Vaisala) frequency N2), `seawater.sound_speed` (Speed of sound in sea water)
