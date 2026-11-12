---
name: et.flux.energy_closure
description: Surface energy-balance closure of flux-tower data (regression slope and energy balance ratio) (Hydroclimatology and land–atmosphere).
---

# Surface energy-balance closure of flux-tower data (regression slope and energy balance ratio)

`et.flux.energy_closure` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[latent_heat_flux,sensible_heat_flux,net_radiation,ground_heat_flux]`
- Out `file`: `table<static,$s>[latent_heat_flux,sensible_heat_flux]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `daytime_only` | boolean | `false` |  |

## Methods

### Energy-balance closure by OLS slope and energy balance ratio (`ebc.ols_ebr`)
Regress H + LE on Rn − G by ordinary least squares over half-hours with all four fluxes present (slope and intercept), and compute the energy balance ratio as the sum of H + LE over the sum of Rn − G.
- References: Wilson2002 (Wilson, K., Goldstein, A., Falge, E., Aubinet, M., Baldocchi, D., Berbigier, P., et al. (2002). Energy balance closure at FLUXNET sites. Agricultural and Forest Meteorology, 113(1–4), 223–243.); Knauer2018 (Knauer, J., El-Madany, T. S., Zaehle, S., & Migliavacca, M. (2018). Bigleaf—An R package for the calculation of physical and physiological ecosystem properties from eddy covariance data. PLoS ONE, 13(8), e0201114.)
- Implementations: `r:bigleaf::energy.closure`
- Validation sources: package_tests: bigleaf examples for energy.closure
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `ameriflux-base`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
