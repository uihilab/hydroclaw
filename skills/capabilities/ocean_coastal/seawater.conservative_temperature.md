---
name: seawater.conservative_temperature
description: Conservative temperature from in-situ temperature (Physical oceanography, coastal hydrodynamics and sea level).
---

# Conservative temperature from in-situ temperature

`seawater.conservative_temperature` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[sea_water_conservative_temperature,sea_water_absolute_salinity,sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`

## Methods

### TEOS-10 Conservative Temperature (`ct.teos10`)
Use when: Default for new work and the open ocean (TEOS-10).

Compute Absolute Salinity from practical salinity, then Conservative Temperature from Absolute Salinity, in-situ temperature and pressure (potential enthalpy referenced to 0 dbar divided by cp0).
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.); McDougall2003 (McDougall, T. J. (2003). Potential enthalpy: A conservative oceanic variable for evaluating heat content and heat fluxes. Journal of Physical Oceanography, 33(5), 945–963.)
- Implementations: `python:gsw.CT_from_t`, `r:gsw::gsw_CT_from_t`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; CT from SA, t, p within 1e-13 degC

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
- Feeds: `seawater.absolute_salinity` (Absolute salinity from practical salinity), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.buoyancy_frequency` (Squared buoyancy (Brunt-Vaisala) frequency N2), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
