---
name: ocean.heat_content
description: Ocean heat content of a depth layer (Physical oceanography, coastal hydrodynamics and sea level).
---

# Ocean heat content of a depth layer

`ocean.heat_content` · Physical oceanography, coastal hydrodynamics and sea level · Vertical profiles: mixed layer, heat content, steric height. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `profile<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure]`
- Out `file`: `series<$t,$s>[ocean_heat_content]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `top_m` | number | `0` |  |
| `bottom_m` | number | `700` |  |

## Methods

### Heat content from Conservative Temperature (potential enthalpy) (`ohc.teos10`)
Use when: Default: heat content from potential enthalpy.

Compute Conservative Temperature and in-situ density; integrate rho · cp0 · Θ over depth between the layer limits by the trapezoidal rule (cp0 = 3991.86795711963 J kg-1 K-1), relative to 0 degC or to a climatology.
- References: McDougall2003 (McDougall, T. J. (2003). Potential enthalpy: A conservative oceanic variable for evaluating heat content and heat fluxes. Journal of Physical Oceanography, 33(5), 945–963.); IOC2010 (IOC, SCOR, & IAPSO. (2010). The international thermodynamic equation of seawater – 2010: Calculation and use of thermodynamic properties (Intergovernmental Oceanographic Commission, Manuals and Guides No. 56). UNESCO.)
- Implementations: `python:scipy.integrate.trapezoid`
- Validation sources: cross_implementation: TEOS-10 versus potential-temperature heat content on the same profiles
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Heat content from potential temperature (Levitus et al. 2012 convention) (`ohc.levitus`)
Use when: Comparison with published 0–700 m heat-content series.

Compute potential temperature, density and specific heat with EOS-80; integrate rho · cp · θ over the 0-700 m (or 0-2000 m) layer and express it as an anomaly from the climatology.
- References: Levitus2012 (Levitus, S., Antonov, J. I., Boyer, T. P., Baranova, O. K., Garcia, H. E., Locarnini, R. A., Mishonov, A. V., Reagan, J. R., Seidov, D., Yarosh, E. S., & Zweng, M. M. (2012). World ocean heat content and thermosteric sea level change (0–2000 m), 1955–2010. Geophysical Research Letters, 39, L10603.)
- Implementations: `python:seawater.eos80.ptmp`
- Validation sources: published: NOAA NCEI global ocean heat content anomalies (0-700 m, 0-2000 m)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Layer limits and reference (0 °C or climatology).

## Pitfalls
- Heat content relative to 0 °C has no physical meaning on its own; report changes or anomalies over a fixed layer.

## Where its data come from and go
- Fed by: dataset `argo-profiles`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 62 analyses that take any series.
