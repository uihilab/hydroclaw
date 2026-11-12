---
name: et.reference.radiation
description: Reference or potential evapotranspiration from radiation and temperature (Priestley–Taylor, Abtew) (Hydroclimatology and land–atmosphere).
---

# Reference or potential evapotranspiration from radiation and temperature (Priestley–Taylor, Abtew)

`et.reference.radiation` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<daily,$s>[air_temperature_max,air_temperature_min,shortwave_radiation]`
- Out `file`: `$k<daily,$s>[reference_evapotranspiration]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `elevation` | number |  |  |
| `alpha` | number | `1.26` |  |

## Methods

### Priestley–Taylor (`et.priestley_taylor`)
Use when: Humid sites without wind or humidity data.

Potential ET is α (1.26 by default) times equilibrium evaporation Δ/(Δ+γ)·(Rn − G)/λ, with Rn estimated from Rs and temperature by the FAO-56 procedure and G = 0 at daily step.
- References: PriestleyTaylor1972 ()
- Implementations: `python:pyet.priestley_taylor`, `r:Evapotranspiration::ET.PriestleyTaylor`, `node:hydro.analyze.hydro.ETPriestelyTaylor`
- Validation sources: cross_implementation: pyet versus Evapotranspiration::ET.PriestleyTaylor
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Abtew radiation method (`et.abtew`)
Use when: Humid sites without wind or humidity data.

ET is proportional to incoming shortwave radiation divided by the latent heat of vaporization, with Abtew's empirical coefficient (0.53 for daily totals).
- References: Abtew1996 (Abtew, W. (1996). Evapotranspiration measurements and modeling for three wetland systems in South Florida. Journal of the American Water Resources Association, 32(3), 465–473.)
- Implementations: `python:pyet.abtew`, `r:Evapotranspiration::ET.Abtew`
- Validation sources: cross_implementation: pyet versus Evapotranspiration::ET.Abtew
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, dataset `daymet`, dataset `gridmet`, dataset `camels-us-forcing-daymet`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `drought.index.eddi` (Evaporative Demand Drought Index)
