---
name: seawater.sound_speed
description: Speed of sound in sea water (Physical oceanography, coastal hydrodynamics and sea level).
---

# Speed of sound in sea water

`seawater.sound_speed` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[sound_speed_in_sea_water,sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`

## Methods

### TEOS-10 sound speed (`sound.teos10`)
Use when: Default for new work and the open ocean (TEOS-10).

Compute Absolute Salinity and Conservative Temperature and evaluate the speed of sound from the TEOS-10 Gibbs function (75-term expression).
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.)
- Implementations: `python:gsw.sound_speed`, `r:gsw::gsw_sound_speed`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; sound speed within 5e-12 m/s

### UNESCO (Chen and Millero) sound speed (`sound.chen_millero`)
Use when: Reproducing pre-2010 results (EOS-80).

Evaluate the Chen and Millero (1977) polynomial in practical salinity, in-situ temperature and pressure.
- References: ChenMillero1977 (Chen, C.-T., & Millero, F. J. (1977). Speed of sound in seawater at high pressures. The Journal of the Acoustical Society of America, 62(5), 1129–1135.)
- Implementations: `python:seawater.eos80.svel`, `r:oce::swSoundSpeed`
- Validation sources: cross_implementation: python-seawater versus oce::swSoundSpeed(eos='unesco')
- Runs: package call `seawater.eos80.svel`, tested: 2026-11-08, generic caller through the runner: Argo float 6902746 cycle 10 profile

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
- Feeds: `seawater.absolute_salinity` (Absolute salinity from practical salinity), `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.buoyancy_frequency` (Squared buoyancy (Brunt-Vaisala) frequency N2), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
