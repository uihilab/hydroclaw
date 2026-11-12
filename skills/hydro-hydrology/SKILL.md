---
name: hydro-hydrology
description: Land hydrology: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: hydrology
---

# Land hydrology

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Fetching observations, catalogs and basin geometry
- `fetch.streamflow.daily`: Daily values at a gage (discharge by default; stage with parameter_code 00065)
- `fetch.streamflow.peaks`: Annual peak streamflow (water-year maxima with qualification codes)
- `fetch.streamflow.measurements`: Field measurements of gage height and discharge
- `fetch.site.metadata`: Gage metadata and drainage area
- `fetch.groundwater.levels`: Groundwater levels at a well (daily values or discrete field readings)
- `fetch.basin.attributes`: Static basin attributes for many gages (topography, climate, soils, land cover, human influence)
- `fetch.basin.timeseries`: Basin-averaged time series from a large-sample catalog (e.g. CAMELS forcings)
- `fetch.snow.station`: Daily snow-station data (SWE, precipitation, temperature, snow depth)
- `fetch.earthdata.grid`: Gridded product from NASA Earthdata (GRACE mascons, GLDAS)
- `fetch.groundwater.levels.area`: Groundwater levels of the wells in an area (continuous records or field readings)
- `fetch.groundwater.sites`: Wells in an area with their depth, aquifer and land-surface altitude
- `fetch.groundwater.grid`: Gridded water-storage products over HTTP (GRACE mascons)
- `fetch.hydrogeology`: Hydrogeologic maps: principal aquifers and global permeability and porosity (GLHYMPS)
- `fetch.streamflow.sites`: Stream gages in an area with drainage area and length of the daily discharge record

### Streamflow QA, flow-duration curves, signatures and timing
- Collect per-gage results in one site table keyed by gage id, with drainage area and period.

- `qaqc.streamflow`: Streamflow QA/QC and gap filling
- `streamflow.fdc`: Flow-duration curve
- `streamflow.signatures`: Hydrologic signatures (CAMELS / TOSSH sets) per gage
- `streamflow.timing`: Annual streamflow timing (centre of volume, spring pulse onset)
- `stats.percentile_rank`: Percentile of a value vs. record

### Flood frequency: at-site, low outliers, regional, regression, non-stationary
- `frequency.flood.annual`: At-site flood frequency from annual peaks
- `frequency.flood.low_outliers`: Potentially influential low floods (low-outlier test)
- `frequency.flood.regression`: Regional regression of flood quantiles on basin characteristics (ungaged estimation)
- `frequency.flood.nonstationary`: Non-stationary flood frequency: magnification factors and design-life risk
- `flood.inundation.simulation`: Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall

### Low-flow frequency statistics
- `lowflow.statistics`: Low-flow frequency (n-day, T-year low flows such as 7Q10 and 30Q5)

### Baseflow separation, recession analysis and event separation
- `baseflow.separation`: Baseflow separation and BFI
- `recession.analysis`: Recession analysis (recession constant, -dQ/dt = aQ^b, master recession curve)
- `events.rainfall_runoff`: Rainfall-runoff event separation and event runoff coefficients

### Stage-discharge rating curves
- `rating.curve.fit`: Fit a stage-discharge rating curve to field measurements
- `rating.curve.apply`: Discharge from stage through a rating curve

### Rainfall-runoff models, routing and model skill
- `model.rainfall_runoff`: Rainfall-runoff model simulation with calibration
- `routing.channel`: Channel flood routing of an inflow hydrograph
- `stats.model_skill`: Model skill of simulated against observed series (KGE, NSE, PBIAS)

### Catchment water balance, Budyko analysis and elasticity
- `balance.catchment`: Catchment water balance
- `balance.budyko`: Budyko analysis: aridity and evaporative indices with a fitted curve parameter
- `balance.elasticity`: Precipitation elasticity of streamflow

### Snowmelt models and snowpack metrics
- `snow.melt_model`: Snow accumulation and melt model (SWE from precipitation and temperature)
- `snow.metrics`: Annual snowpack metrics (peak SWE and date, melt-out date, snow duration, melt rate)

### Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage
- `groundwater_level` is in m (or ft, stated) with its reference: depth below land surface or head above a datum. Set `orientation` when levels are depth to water, so the analyses invert depth to head; mixing the two in one analysis reverses trends.
- Pumping and nearby withdrawals dominate many hydrographs; `groundwater.signatures`, `groundwater.sgi` and `groundwater.well_trends` then describe the well, not natural recharge, unless the well is known to be unaffected.
- For every well analysed, report the site id, aquifer, well depth, period, number of readings, level reference and units.

- `groundwater.hydrograph_model`: Groundwater hydrograph model (head response to precipitation and evaporation)
- `groundwater.recharge`: Groundwater recharge from water levels
- `storage.groundwater.grace`: Groundwater storage anomaly from GRACE TWS minus soil-water and snow storage
- `groundwater.signatures`: Groundwater hydrograph signatures (Heudorfer et al. index set)
- `groundwater.level_statistics`: Annual groundwater-level statistics and the percentile of the latest reading
- `groundwater.sgi`: Standardized Groundwater Index (SGI)
- `groundwater.barometric_efficiency`: Barometric efficiency and barometric-response correction of water levels
- `groundwater.aquifer_test`: Aquifer (pumping) test analysis: transmissivity and storativity from drawdown
- `groundwater.stream_depletion`: Stream depletion by a pumping well (analytical solutions)
- `groundwater.well_trends`: Trends at many wells with field significance (Mann-Kendall, Sen slope, false discovery rate)
- `groundwater.storage_change`: Groundwater storage change from mapped head change and storage coefficient

### Basin delineation
- `geo.basin.delineate`: Upstream basin polygon of a gage or outlet, with drainage area
