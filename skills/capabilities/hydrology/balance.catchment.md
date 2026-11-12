---
name: balance.catchment
description: Catchment water balance (Land hydrology).
---

# Catchment water balance

`balance.catchment` · Land hydrology · Catchment water balance, Budyko analysis and elasticity. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `precip_file`: `series<*,*>[precipitation]`
- In `streamflow_file`: `series<daily,point>[discharge]`
- In `site`: `table<static,point>[drainage_area]:attributes (optional)`
- In `et_file`: `series<*,*>[evapotranspiration] (optional)`
- In `grace_file`: `series<monthly,*>[terrestrial_water_storage] (optional)`
- Out `file`: `table<annual,basin>[precipitation,evapotranspiration,runoff]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `basin_area_km2` | number |  |  |
| `year_start_month` | integer | `10` |  |

## Methods

### Monthly and water-year P - ET - dS - Q closure (`wb.water_year_closure`)
Convert discharge to runoff depth with drainage area; aggregate precipitation, runoff and (if given) ET to months and water years; with no ET input, ET is estimated as P - Q over complete water years assuming negligible storage change; report residuals and runoff ratios.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Implementations: `python:pandas.DataFrame.resample`
- Validation sources: cross_implementation: hydro-water-balance versus an independent pandas calculation, USGS 01646500 WY1992-2024 (within 0.1 mm)
- Runs: through `hydro-water-balance` (no separate library entry)

### Water balance with GRACE storage change (`wb.grace_storage`)
Compute monthly storage change as the centred difference of basin-mean GRACE TWS anomalies; close P - ET - Q - dS per month and water year and report the residual.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Watkins2015 (Watkins, M. M., Wiese, D. N., Yuan, D.-N., Boening, C., & Landerer, F. W. (2015). Improved methods for observing Earth's time variable mass distribution with GRACE using spherical cap mascons. Journal of Geophysical Research: Solid Earth, 120, 2648–2671.)
- Implementations: `python:pandas.Series.diff`
- Runs: through `hydro-water-balance` (no separate library entry)

Skills that run this capability: `hydro-water-balance` (validated).

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Checks
- Runoff ratios above 1 indicate unit errors in drainage area (mi2 vs km2) or flow (ft3 s-1 vs m3 s-1).

## Reporting
- Per gage: drainage area, mean flow, runoff (mm yr-1) and runoff ratio.
- Mean annual P, Q and ET (or P − Q) and the closure residual by water year.

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `nclimdiv`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `ameriflux-base`, dataset `usgs-nwis-daily-discharge`, dataset `usgs-nwis-site`, dataset `camels-us-streamflow`, dataset `camels-us-forcing-daymet`, dataset `nldi-nhdplus-basins`, dataset `nrcs-snotel-daily`, `precip.annual_maxima.durations` (Annual maxima of n-minute, n-hour and n-day precipitation totals), `et.actual.complementary` (Actual evapotranspiration from routine weather by the complementary relationship), `et.actual.flux` (Actual evapotranspiration from eddy-covariance latent heat flux), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `balance.budyko` (Budyko analysis: aridity and evaporative indices with a fitted curve parameter), `balance.elasticity` (Precipitation elasticity of streamflow)
- Also accepted by 19 analyses that take any series.
