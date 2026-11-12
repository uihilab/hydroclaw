---
name: hydro-hydroclimate
description: Hydroclimatology and land–atmosphere: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: hydroclimate
---

# Hydroclimatology and land–atmosphere

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers
- `fetch.climate.daily`: Daily climate (P, T, PET, radiation, wind, humidity) at a point
- `fetch.climate.station`: Station and climate-division records (GHCN-Daily, AgriMet, Meteostat, nClimDiv)
- `fetch.climate.gridded`: Gridded daily or monthly climate fields (PRISM, Daymet, gridMET, CHIRPS, ERSSTv5, ERA5 monthly)
- `fetch.forcing.gridded`: Hourly gridded meteorological forcing (AORC, NLDAS-2, ERA5)
- `fetch.climate.index_table`: Published monthly climate-mode index tables (NOAA CPC, NCEI, PSL)
- `fetch.climate.projections`: CMIP6 model output from cloud catalogues (Pangeo) or ESGF
- `fetch.flux.tower`: Eddy-covariance flux-tower records (AmeriFlux BASE)

### Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics
- Timescales: 1–3 months for meteorological and soil-moisture drought, 6 for seasonal, 12–24 for hydrological drought and reservoirs.
- Classes (McKee1993): 0 to −0.99 mild, −1.0 to −1.49 moderate, −1.5 to −1.99 severe, ≤ −2.0 extreme.
- The first k − 1 months of a k-month index are undefined; do not fill them.
- The calibration period sets the zero; changing it shifts every value and the trend in event counts.
- Report for each index the timescales, distribution and fitting method, calibration period (`calibration_start`, `calibration_end`), PET method, and data source with period.

- `drought.index.spi`: Standardized Precipitation Index
- `drought.index.spei`: Standardized Precipitation–Evapotranspiration Index
- `drought.index.pdsi`: Palmer Drought Severity Index (original or self-calibrated) with PHDI and Z-index
- `drought.index.eddi`: Evaporative Demand Drought Index
- `drought.events`: Drought events by run theory: onset, end, duration, severity, intensity

### ETCCDI climate-extreme indices, heat waves and compound hot–dry events
- `climate.indices`: ETCCDI climate-extreme indices from daily precipitation and temperature
- `climate.extremes.precipitation`: ETCCDI precipitation-extreme indices (Rx1day, Rx5day, R95pTOT, R10mm, SDII, PRCPTOT, CDD, CWD)
- `climate.extremes.temperature`: ETCCDI temperature-extreme indices (TXx, TNn, FD, SU, ID, TR, TX90p, TN10p, WSDI, CSDI, GSL, DTR)
- `climate.heatwave`: Heat-wave events and annual heat-wave indices (number, frequency, duration, magnitude, amplitude)
- `climate.compound`: Compound hot–dry, hot–wet, cold–dry and cold–wet day counts and concurrent events

### Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables
- `teleconnection.index.enso`: ENSO index from sea-surface temperature (ONI, Niño 3.4, relative ONI)
- `teleconnection.index.pdo`: Pacific Decadal Oscillation index from North Pacific SST
- `teleconnection.index.nao`: North Atlantic Oscillation index from sea-level pressure
- `teleconnection.index.amo`: Atlantic Multidecadal Oscillation index from North Atlantic SST
- `teleconnection.phase`: Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index
- `teleconnection.composite`: Composites of a hydrologic variable or field by climate-mode phase, with significance
- `teleconnection.lagged_correlation`: Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields)

### Annual maxima of n-hour and n-day totals and intensity–duration–frequency curves
- `precip.annual_maxima.durations`: Annual maxima of n-minute, n-hour and n-day precipitation totals
- `precip.idf`: Precipitation-frequency estimates and IDF curves from annual maxima by duration

### Reference, potential and actual evapotranspiration and flux-tower energy balance
- Reference ET (ET0, ETr), potential ET and actual ET are different quantities; name which one feeds SPEI (`drought.index.spei`), Budyko (`balance.budyko`) or the water balance (`balance.catchment`).

- `et.reference`: Reference evapotranspiration from daily weather by combination equations (FAO-56, ASCE standardized, Penman)
- `et.reference.radiation`: Reference or potential evapotranspiration from radiation and temperature (Priestley–Taylor, Abtew)
- `et.reference.temperature`: Reference or potential evapotranspiration from temperature only (Hargreaves, Thornthwaite, Hamon, Oudin)
- `et.actual.complementary`: Actual evapotranspiration from routine weather by the complementary relationship
- `et.actual.flux`: Actual evapotranspiration from eddy-covariance latent heat flux
- `et.flux.energy_closure`: Surface energy-balance closure of flux-tower data (regression slope and energy balance ratio)

### Evaluation of gridded, satellite and reanalysis products against stations
- Score all products over one accumulation window; align day boundaries (see the dataset notes) before daily scoring.
- Regrid all products to the coarsest grid conservatively, or extract every product at the gauges; score on a common valid mask and a common period.
- Name the reference, resolutions, period, day boundary and regridding method.

- `eval.product.continuous`: Continuous error statistics of a product against reference observations (bias, RMSE, correlation, KGE)
- `eval.product.categorical`: Categorical detection skill of a product against reference observations (POD, FAR, CSI, frequency bias, HSS)

### Bias adjustment, statistical downscaling and climate-change signals from model ensembles
- `downscale.bias_adjust`: Bias adjustment and statistical downscaling of model output against observations
- `climate.change_signal`: Climate-change signal of an ensemble (change factors per model, ensemble statistics and model agreement)
