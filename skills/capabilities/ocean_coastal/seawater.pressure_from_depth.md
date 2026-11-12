---
name: seawater.pressure_from_depth
description: Sea pressure from depth (and latitude) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Sea pressure from depth (and latitude)

`seawater.pressure_from_depth` · Physical oceanography, coastal hydrodynamics and sea level · Seawater thermodynamics (TEOS-10 and EOS-80). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[depth,$v]`
- Out `file`: `$k<$t,$s>[depth,sea_water_pressure,$v]`

## Methods

### TEOS-10 sea pressure from height (`pressure.teos10`)
Use when: Default for new work and the open ocean (TEOS-10).

Convert depth to height z = -depth and compute sea pressure from z and latitude with the TEOS-10 75-term specific-volume expression and the latitude-dependent gravity.
- References: IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.); McDougallBarker2011 (McDougall, T. J., & Barker, P. M. (2011). Getting started with TEOS-10 and the Gibbs Seawater (GSW) Oceanographic Toolbox. SCOR/IAPSO WG127.)
- Implementations: `python:gsw.p_from_z`, `r:gsw::gsw_p_from_z`
- Validation sources: check_values: TEOS-10 GSW check values used by the GSW-Python tests
- Runs: library script `python/seawater.teos10.py`, tested: 2026-11-09, through the runner: TEOS-10 GSW check values (gsw_cv_v3_0, IOC et al. 2010), 3 casts, 98 levels; pressure from z and latitude within 7e-12 dbar

### EOS-80 pressure from depth (Saunders) (`pressure.saunders1981`)
Use when: Reproducing pre-2010 results (EOS-80).

Compute pressure from depth and latitude with Saunders' (1981) practical conversion for a standard ocean.
- References: Saunders1981 (Saunders, P. M. (1981). Practical conversion of pressure to depth. Journal of Physical Oceanography, 11(4), 573–574.)
- Implementations: `python:seawater.eos80.pres`
- Validation sources: cross_implementation: seawater.eos80.pres versus gsw.p_from_z (differences below 0.1 dbar in the upper 2000 m)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `woa23-temperature-salinity`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.peaks_over_threshold`, `transform.climatology`
