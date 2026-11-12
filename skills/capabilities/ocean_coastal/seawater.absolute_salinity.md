---
name: seawater.absolute_salinity
description: Absolute salinity from practical salinity (Physical oceanography, coastal hydrodynamics and sea level).
---

# Absolute salinity from practical salinity

`seawater.absolute_salinity` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[sea_water_absolute_salinity,sea_water_practical_salinity,sea_water_pressure,$v]`

## Methods

### TEOS-10 Absolute Salinity with the anomaly ratio atlas (`absolute_salinity.teos10_saar`)
Use when: Default for new work and the open ocean (TEOS-10).

Convert practical salinity to Reference Salinity, then add the Absolute Salinity Anomaly interpolated in longitude, latitude and pressure from the McDougall et al. (2012) atlas.
- References: McDougall2012 (McDougall, T. J., Jackett, D. R., Millero, F. J., Pawlowicz, R., & Barker, P. M. (2012). A global algorithm for estimating Absolute Salinity. Ocean Science, 8(6), 1123–1134.); Millero2008 (Millero, F. J., Feistel, R., Wright, D. G., & McDougall, T. J. (2008). The composition of Standard Seawater and the definition of the Reference-Composition Salinity Scale. Deep-Sea Research Part I, 55(1), 50–72.); IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.)
- Implementations: `python:gsw.SA_from_SP`, `r:gsw::gsw_SA_from_SP`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; SA from SP, p, lon, lat within 1e-13 g/kg

### Reference Salinity (no anomaly) (`absolute_salinity.reference`)
Use when: Estuaries and coastal water of unknown composition.

Scale practical salinity by 35.16504/35 g kg-1 to obtain Reference Salinity, used as Absolute Salinity where the anomaly is neglected (e.g. coastal waters with unknown composition).
- References: Millero2008 (Millero, F. J., Feistel, R., Wright, D. G., & McDougall, T. J. (2008). The composition of Standard Seawater and the definition of the Reference-Composition Salinity Scale. Deep-Sea Research Part I, 55(1), 50–72.)
- Implementations: `python:gsw.SR_from_SP`, `r:gsw::gsw_SR_from_SP`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: package call `gsw.SR_from_SP`, tested: 2026-11-08, generic caller through the runner: Argo float 6902746 cycle 10 profile

## Checks
- Each profile needs longitude and latitude for the Absolute Salinity anomaly.

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
