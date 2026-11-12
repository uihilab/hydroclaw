---
name: et.actual.flux
description: Actual evapotranspiration from eddy-covariance latent heat flux (Hydroclimatology and land–atmosphere).
---

# Actual evapotranspiration from eddy-covariance latent heat flux

`et.actual.flux` · Hydroclimatology and land–atmosphere · Reference, potential and actual evapotranspiration and flux-tower energy balance. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[latent_heat_flux,sensible_heat_flux,net_radiation,air_temperature]`
- Out `file`: `series<$t,$s>[evapotranspiration]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `closure` | string (none, bowen_ratio) | `"none"` |  |
| `window_days` | integer | `15` | Moving window for the closure correction |

## Methods

### ET from latent heat flux (`aet.flux_le`)
Convert gap-filled latent heat flux to evaporated water with the temperature-dependent latent heat of vaporization; sum half-hourly values to daily totals (glue transform.resample with agg=sum).
- References: Knauer2018 (Knauer, J., El-Madany, T. S., Zaehle, S., & Migliavacca, M. (2018). Bigleaf—An R package for the calculation of physical and physiological ecosystem properties from eddy covariance data. PLoS ONE, 13(8), e0201114.); Pastorello2020 (Pastorello, G., Trotta, C., Canfora, E., Chu, H., Christianson, D., Cheah, Y.-W., et al. (2020). The FLUXNET2015 dataset and the ONEFlux processing pipeline for eddy covariance data. Scientific Data, 7, 225.)
- Implementations: `r:bigleaf::LE.to.ET`
- Validation sources: package_tests: bigleaf examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### ET from latent heat flux with Bowen-ratio energy-balance closure (`aet.flux_bowen_closure`)
Within a moving window, compute the energy balance ratio (H + LE)/(Rn − G) and scale LE (and H) by its inverse so the Bowen ratio is preserved and the energy balance closes; convert the corrected LE to ET as in the uncorrected method.
- Assumes Turbulent fluxes close the surface energy balance (H + LE close to Rn − G): checked by `et.flux.energy_closure`
- References: Twine2000 (Twine, T. E., Kustas, W. P., Norman, J. M., Cook, D. R., Houser, P. R., Meyers, T. P., et al. (2000). Correcting eddy-covariance flux underestimates over a grassland. Agricultural and Forest Meteorology, 103(3), 279–300.); Pastorello2020 (Pastorello, G., Trotta, C., Canfora, E., Chu, H., Christianson, D., Cheah, Y.-W., et al. (2020). The FLUXNET2015 dataset and the ONEFlux processing pipeline for eddy covariance data. Scientific Data, 7, 225.)
- Validation sources: published: FLUXNET2015 LE_CORR (energy-balance-corrected latent heat)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- The energy-balance closure ratio from `et.flux.energy_closure` for the tower.

## Where its data come from and go
- Fed by: dataset `ameriflux-base`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `balance.catchment` (Catchment water balance)
- Also accepted by 62 analyses that take any series.
