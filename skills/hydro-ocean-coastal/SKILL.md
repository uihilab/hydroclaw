---
name: hydro-ocean-coastal
description: Physical oceanography, coastal hydrodynamics and sea level: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: ocean_coastal
---

# Physical oceanography, coastal hydrodynamics and sea level

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation
- `tide.harmonic_analysis`: Tidal harmonic analysis with nodal corrections
- `tide.prediction`: Astronomical tide prediction from harmonic constituents
- `tide.lowpass`: Tide-killing low-pass filter (sub-tidal sea level)
- `tide.datums`: Tidal datums (MHHW, MHW, MSL, MTL, MLW, MLLW, GT) from water levels
- `tide.skew_surge`: Skew surge per tidal cycle
- `tide.surge_dependence`: Tide-surge interaction test (dependence of skew surge on predicted high water)

### Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios
- `sea_level` is in m relative to a stated datum. CO-OPS hourly levels come relative to MSL and monthly means relative to station datum (STND); convert to one datum before differencing or comparing.
- Screen gauge records for spikes and datum jumps with `qaqc.range` and `changepoint.single` before rates, acceleration or extremes.
- For surge, prefer `tide.skew_surge` to the detided residual from `transform.difference`: the residual carries tide-surge interaction and small timing errors near high water.
- `sealevel.htf_days` and `sealevel.extremes.still_water` refer to MHHW from `noaa-coops-datums`; a datum from another epoch shifts every count.

- `sealevel.acceleration`: Sea-level acceleration from a quadratic fit
- `sealevel.vlm.estimate`: Vertical land motion at a tide gauge
- `sealevel.vlm.adjust`: Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion
- `sealevel.inverse_barometer`: Inverse-barometer correction of sea level
- `sealevel.extremes.still_water`: Extreme still-water levels from monthly extremes (exceedance probability levels)
- `sealevel.extremes.joint_tide_surge`: Extreme sea levels by joint probability of tide and surge
- `sealevel.htf_days`: High-tide (minor) flooding day counts against a flood threshold
- `sealevel.scenarios.local`: Local sea-level rise scenario trajectories at a site

### Seawater thermodynamics (TEOS-10 and EOS-80)
- Use one equation of state throughout and report it: TEOS-10 (SA, CT, sigma0) or EOS-80 (SP, potential temperature, sigma-theta). Mixing them (sigma0 against sigma-theta, CT against potential temperature) gives small but systematic offsets.
- Units: sea pressure in dbar (absolute minus 10.1325), practical salinity (PSS-78, unitless), in-situ temperature in °C, Absolute Salinity in g kg-1; depth is positive down.

- `seawater.pressure_from_depth`: Sea pressure from depth (and latitude)
- `seawater.absolute_salinity`: Absolute salinity from practical salinity
- `seawater.conservative_temperature`: Conservative temperature from in-situ temperature
- `seawater.density`: In-situ density and potential density anomaly (sigma-theta)
- `seawater.buoyancy_frequency`: Squared buoyancy (Brunt-Vaisala) frequency N2
- `seawater.sound_speed`: Speed of sound in sea water
- `seawater.spiciness`: Spiciness (water-mass variable orthogonal to density)

### Vertical profiles: mixed layer, heat content, steric height
- `ocean.profile_extract`: Vertical profiles from a 3-D gridded ocean field at points
- `ocean.mixed_layer_depth`: Mixed-layer depth from temperature and salinity profiles
- `ocean.heat_content`: Ocean heat content of a depth layer
- `ocean.steric_sea_level`: Steric sea level (with thermosteric and halosteric parts)

### Sea-surface temperature event products
- `sst.marine_heatwaves`: Marine heatwave detection and metrics

### Wave spectra, sea-state parameters, wave climate and environmental contours
- Wave directions are "from" and current directions "toward"; NDBC follows that convention.

- `waves.spectral_parameters`: Sea-state parameters from wave spectra (Hm0, Tp, Te, Tm02, energy flux, direction)
- `waves.environmental_contours`: Environmental contours of joint sea states (Hs with a period)
- `waves.scatter_diagram`: Wave climate scatter diagram (joint occurrence of Hs and period)

### Current rotation, principal axes and tidal ellipses
- `currents.rotation`: Rotate currents to principal or chosen axes
- `currents.tidal_ellipses`: Tidal current ellipses (major and minor axes, inclination, phase)

### Ocean and coastal data access
- `fetch.coops`: NOAA CO-OPS Data and Metadata APIs (water levels, predictions, datums, harmonic constituents, sea level trends)
- `fetch.psmsl`: PSMSL revised local reference (RLR) mean sea level files
- `fetch.uhslc_erddap`: UHSLC tide-gauge data from the UHSLC ERDDAP server
- `fetch.ndbc`: NOAA NDBC buoy historical files (standard meteorological, spectral wave)
- `fetch.argo`: Argo float profiles through argopy (GDAC or ERDDAP)
- `fetch.ocean_opendap`: Gridded ocean products over OPeNDAP/THREDDS (WOA, OISST, ERSST)
- `fetch.copernicus_marine`: Copernicus Marine Service products through the Copernicus Marine Toolbox
- `fetch.ocean_http`: Published ocean tables over HTTP (sea-level rise scenarios, GNSS velocities)
- `fetch.storm_tracks`: Tropical cyclone best tracks (NHC HURDAT2)
