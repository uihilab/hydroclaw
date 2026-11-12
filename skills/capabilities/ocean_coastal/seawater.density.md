---
name: seawater.density
description: In-situ density and potential density anomaly (sigma-theta) (Physical oceanography, coastal hydrodynamics and sea level).
---

# In-situ density and potential density anomaly (sigma-theta)

`seawater.density` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[sea_water_density,sea_water_sigma_theta,sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `reference_pressure_dbar` | number | `0` |  |

## Methods

### TEOS-10 density and sigma0 (75-term expression) (`density.teos10`)
Use when: Default for new work and the open ocean (TEOS-10).

Compute Absolute Salinity and Conservative Temperature; evaluate in-situ density with the 75-term polynomial for specific volume and potential density anomaly referenced to 0 dbar (sigma0).
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.); Roquet2015 (Roquet, F., Madec, G., McDougall, T. J., & Barker, P. M. (2015). Accurate polynomial expressions for the density and specific volume of seawater using the TEOS-10 standard. Ocean Modelling, 90, 29–43.)
- Implementations: `python:gsw.rho`, `r:gsw::gsw_rho`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; in-situ density within 5e-12 kg/m3

### EOS-80 density and sigma-theta (`density.eos80`)
Use when: Reproducing pre-2010 results (EOS-80).

Evaluate the UNESCO 1980 equation of state with practical salinity, in-situ temperature and pressure; sigma-theta is potential density at 0 dbar minus 1000 kg m-3.
- References: MilleroPoisson1981 (Millero, F. J., & Poisson, A. (1981). International one-atmosphere equation of state of seawater. Deep-Sea Research Part A, 28(6), 625–629.)
- Implementations: `python:seawater.eos80.dens`, `r:oce::swRho`
- Validation sources: cross_implementation: python-seawater versus oce::swRho(eos='unesco')
- Runs: package call `seawater.eos80.dens`, tested: 2026-11-08, generic caller through the runner: Argo float 6902746 cycle 10 profile (106 levels)

## Reporting
- Reference pressure for potential density.

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
- Feeds: `seawater.absolute_salinity` (Absolute salinity from practical salinity), `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.buoyancy_frequency` (Squared buoyancy (Brunt-Vaisala) frequency N2), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
