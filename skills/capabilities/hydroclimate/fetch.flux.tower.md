---
name: fetch.flux.tower
description: Eddy-covariance flux-tower records (AmeriFlux BASE) (Hydroclimatology and land–atmosphere).
---

# Eddy-covariance flux-tower records (AmeriFlux BASE)

`fetch.flux.tower` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<$t,point>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  | AmeriFlux site id, e.g. US-Ha1 |
| `product` | string (BASE, FLUXNET) | `"BASE"` |  |
| `variables` | string[] |  |  |

## Methods

### AmeriFlux BASE or FLUXNET files for a site (`fetch.ameriflux`)
Download the site's BASE (or FLUXNET-processed) archive with the user's AmeriFlux account under the CC-BY-4.0 data policy, read half-hourly records, set -9999 to missing, and map AmeriFlux variable names (LE, H, NETRAD, G, TA, P, VPD, WS, SW_IN, RH) to variable ids.
- References: Novick2018 (Novick, K. A., Biederman, J. A., Desai, A. R., Litvak, M. E., Moore, D. J. P., Scott, R. L., & Torn, M. S. (2018). The AmeriFlux network: A coalition of the willing. Agricultural and Forest Meteorology, 249, 444–456.); Pastorello2020 (Pastorello, G., Trotta, C., Canfora, E., Chu, H., Christianson, D., Cheah, Y.-W., et al. (2020). The FLUXNET2015 dataset and the ONEFlux processing pipeline for eddy covariance data. Scientific Data, 7, 225.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### AmeriFlux BASE eddy-covariance site data (`ameriflux-base`)
AmeriFlux Management Project (LBNL). Americas flux towers (>500 sites), 1991–present (site dependent), 30 or 60 min. Access needs credentials (token). Cite Novick2018.
