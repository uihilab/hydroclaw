---
name: seawater.buoyancy_frequency
description: Squared buoyancy (Brunt-Vaisala) frequency N2 (Physical oceanography, coastal hydrodynamics and sea level).
---

# Squared buoyancy (Brunt-Vaisala) frequency N2

`seawater.buoyancy_frequency` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure,$v]`
- Out `file`: `$k<$t,$s>[buoyancy_frequency_squared,sea_water_pressure]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `smoothing_df` | number |  | Spline degrees of freedom; raw differences when omitted |

## Methods

### TEOS-10 N2 from adjacent bottles (`n2.teos10`)
Use when: Bottle or Argo levels.

Compute Absolute Salinity and Conservative Temperature; evaluate N2 at mid-pressures between adjacent levels from the thermal expansion and haline contraction coefficients and the vertical differences of CT and SA.
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.)
- Implementations: `python:gsw.Nsquared`, `r:gsw::gsw_Nsquared`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; N2 at 95 mid-pressures within 1e-16 s-2

### EOS-80 N2 by adiabatic levelling (`n2.eos80`)
Use when: Reproducing pre-2010 results (EOS-80).

Adiabatically level adjacent samples to their mid-pressure with the UNESCO 1980 equation of state and compute N2 from the resulting density difference.
- References: MilleroPoisson1981 (Millero, F. J., & Poisson, A. (1981). International one-atmosphere equation of state of seawater. Deep-Sea Research Part A, 28(6), 625–629.)
- Implementations: `python:seawater.geostrophic.bfrq`
- Validation sources: cross_implementation: seawater.bfrq versus gsw.Nsquared
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### N2 from a smoothing-spline fit of sigma-theta (`n2.smoothed`)
Use when: Noisy high-resolution CTD profiles.

Fit a smoothing spline (given degrees of freedom) to sigma-theta against pressure and compute N2 from its derivative, which suppresses noise in high-resolution CTD profiles.
- References: Kelley2018 (Kelley, D. E. (2018). Oceanographic analysis with R. Springer.)
- Implementations: `r:oce::swN2`
- Validation sources: cross_implementation: oce::swN2 with df=NA versus gsw.Nsquared
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `argo-profiles`, `seawater.conservative_temperature` (Conservative temperature from in-situ temperature), `seawater.density` (In-situ density and potential density anomaly (sigma-theta)), `seawater.sound_speed` (Speed of sound in sea water), `seawater.spiciness` (Spiciness (water-mass variable orthogonal to density))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
