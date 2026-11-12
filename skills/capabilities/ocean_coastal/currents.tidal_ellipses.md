---
name: currents.tidal_ellipses
description: Tidal current ellipses (major and minor axes, inclination, phase) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tidal current ellipses (major and minor axes, inclination, phase)

`currents.tidal_ellipses` · Physical oceanography, coastal hydrodynamics and sea level · Current rotation, principal axes and tidal ellipses. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[eastward_sea_water_velocity,northward_sea_water_velocity]`
- Out `file`: `table<static,$s>[eastward_sea_water_velocity,northward_sea_water_velocity]:harmonics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `constituents` | string[] |  |  |

## Methods

### UTide two-dimensional harmonic analysis (`ellipses.utide_2d`)
Use when: Complex-velocity fit with intervals.

Fit constituents to the complex velocity u + iv by least squares with nodal corrections; report semi-major and semi-minor axes, inclination and Greenwich phase of each constituent ellipse with confidence intervals.
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: Codiga2011 (Codiga, D. L. (2011). Unified tidal analysis and prediction using the UTide Matlab functions (Technical Report 2011-01). Graduate School of Oceanography, University of Rhode Island.)
- Implementations: `python:utide.solve`
- Validation sources: package_tests: UTide two-dimensional test cases
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Ellipses from separate u and v harmonic analyses (`ellipses.component_conversion`)
Use when: Separate u and v analyses in R.

Analyse east and north components separately for the same constituent set; convert each constituent's amplitude and phase pairs to rotary components and then to ellipse axes, inclination and phase.
- Assumes Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- References: ThomsonEmery2014 (Thomson, R. E., & Emery, W. J. (2014). Data analysis methods in physical oceanography (3rd ed.). Elsevier.); Pawlowicz2002 (Pawlowicz, R., Beardsley, B., & Lentz, S. (2002). Classical tidal harmonic analysis including error estimates in MATLAB using T_TIDE. Computers & Geosciences, 28(8), 929–937.)
- Implementations: `r:oce::tidem`
- Validation sources: cross_implementation: Separate-component ellipses versus UTide two-dimensional analysis
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Record long enough to resolve the constituents by the Rayleigh criterion (about 29 days for M2/S2, one year for Sa/Ssa, 18.6 years for nodal terms): checked by `qaqc.completeness`
- Regular sampling interval: checked by `qaqc.completeness`

## Reporting
- Ellipse axes, inclination and phase with intervals.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
