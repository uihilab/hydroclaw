---
name: hydro-ocean-physics
description: Use for seawater properties (TEOS-10 or EOS-80), mixed-layer depth, ocean heat content and steric height from profiles, marine heatwaves, wave spectra and wave climate, and current rotation or tidal ellipses.
---

# Ocean Physics

## Tools
- Data: `fetch.argo` (`argo-profiles`; params `bbox`, `float`, `pres_max`, `mode`), `fetch.ocean_opendap` (`woa23-temperature-salinity`, `noaa-oisst-v2.1-daily`, `noaa-oisst-v2.1-anomaly`, `noaa-ersst-v5-monthly`), `fetch.copernicus_marine` (`cmems-glorys12-reanalysis`, stored Copernicus Marine credentials), `fetch.ndbc` (`ndbc-stdmet`, `ndbc-spectral-wave`). Gridded fields to points: `ocean.profile_extract` (3-D) or `transform.point_extract` (SST); regional means: `transform.domain_mean`.
- Seawater chain: `seawater.pressure_from_depth` → `seawater.absolute_salinity` → `seawater.conservative_temperature` → `seawater.density` (`reference_pressure_dbar`), `seawater.buoyancy_frequency` (`smoothing_df`), `seawater.sound_speed`, `seawater.spiciness`.
- Profiles: `ocean.mixed_layer_depth` (`criterion`, `threshold`, `reference_depth_m`), `ocean.heat_content` (`top_m`, `bottom_m`), `ocean.steric_sea_level` (optional `reference` climatology).
- SST events: `sst.marine_heatwaves` (`base_start`, `base_end`, `percentile`, `min_duration`, `max_gap`, `window_half_width`, `smooth_width`).
- Waves: `waves.spectral_parameters` (`depth_m`, `fmin`, `fmax`) → `waves.scatter_diagram`, `waves.environmental_contours` (`return_period_years`, `sea_state_hours`, `period_var`). Hs return levels: `transform.peaks_over_threshold` → `extremes.pot.return_levels` (see hydro-frequency-analysis).
- Currents: `currents.rotation` (`angle_deg`), `currents.tidal_ellipses` (`latitude`, `constituents`). Tidal elevations are in hydro-tides-sea-level.
- Sequence: `find_tools "mixed layer depth"` (or "marine heatwave", "wave spectrum") → `plan_study` with `goal {capability: ...}` and `forEach` over profiles or stations → `run_plan`. No validated compute skill covers this domain yet; methods run through `hydro run_method` with the `method_id`.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| TEOS-10 (`pressure.teos10`, `absolute_salinity.teos10_saar`, `ct.teos10`, `density.teos10`, `sound.teos10`) | Default for new work; open ocean | IOC2010, McDougallBarker2011, McDougall2012, Roquet2015 |
| Reference Salinity (`absolute_salinity.reference`) | Estuaries and coastal water of unknown composition | Millero2008 |
| EOS-80 (`pressure.saunders1981`, `density.eos80`, `sound.chen_millero`, `n2.eos80`) | Reproducing pre-2010 results | Saunders1981, MilleroPoisson1981, ChenMillero1977 |
| N2 from adjacent levels (`n2.teos10`) or spline (`n2.smoothed`) | Bottle or Argo levels; noisy high-resolution CTD (spline) | IOC2010, Kelley2018 |
| Spiciness (`spice.mcdougall_krzysik`, `spice.flament`) | Water masses at equal density; Flament for older comparisons | McDougallKrzysik2015, Flament2002 |
| Mixed layer, hybrid (`mld.holte_talley`) | Argo profiles | HolteTalley2009 |
| Mixed layer, surface threshold (`mld.levitus_threshold`) | Coarse climatological profiles (0.5 °C or 0.125 kg m-3) | deBoyerMontegut2004 |
| Heat content (`ohc.teos10`; `ohc.levitus`) | Potential enthalpy (default); comparison with published 0–700 m series | McDougall2003, Levitus2012 |
| Steric height (`steric.dynamic_height`; `steric.thermo_halo`) | Total steric; split into thermosteric and halosteric parts | IOC2010, Gregory2019 |
| Marine heatwaves (`mhw.hobday2016`; `mhw.hobday2018_categories`) | Events and annual counts; categories I–IV by peak intensity | Hobday2016, Hobday2018, Schlegel2018heatwaveR |
| Spectral moments (`waves.spectral_moments`; `waves.directional_moments`) | Hm0, Tp, Te, Tm02, energy flux; mean direction and spread | Holthuijsen2007, Kuik1988 |
| I-FORM (`contour.iform_pca`, `contour.iform_copula`) or `contour.highest_density` | Design sea states; highest density for a global joint model | EckertGallup2016, MHKiT2024, Haselsteiner2017 |
| Scatter diagram (`scatter.joint_occurrence`) | Wave climate summary, resource assessment | Holthuijsen2007 |
| Principal axes (`rotation.principal_axes`) or fixed angle (`rotation.fixed_angle`) | Dominant flow direction; along-shore or channel axes | ThomsonEmery2014 |
| Ellipses (`ellipses.utide_2d`; `ellipses.component_conversion`) | Complex-velocity fit with intervals; separate u and v analyses in R | Codiga2011, Pawlowicz2002 |

No tool yet: de Boyer Montégut threshold from 10 m (`mld.dbm2004`). Follow step 4 of CLAUDE.md.

## Data and checks
- Units: sea pressure in dbar (absolute minus 10.1325), practical salinity (PSS-78, unitless), in-situ temperature in °C, Absolute Salinity in g kg-1. Depth is positive down; TEOS-10 height z is negative. Absolute Salinity and gravity need longitude and latitude.
- Argo: `mode` standard keeps adjusted values with good QC flags; delayed-mode profiles are preferred for trends.
- Marine heatwaves: daily SST without gaps (`complete`) and a base period of at least 30 years (`min_length_30`); OISST starts in September 1981.
- Waves: NDBC missing codes (99, 999, 9999) are set to missing by the fetch; set `depth_m` for energy flux in finite depth. Contours assume `stationary` and `fitted_distribution`; `sea_state_hours` matches the record step (1 h for NDBC).
- Tidal ellipses: `tidal_record_length` and `equally_spaced` as for elevation analysis.

## Reporting
- Equation of state (TEOS-10 or EOS-80) and whether values are SA and CT or SP and potential temperature; reference pressure for density.
- Mixed-layer criterion and threshold; heat-content layer limits and reference (0 °C or climatology); steric reference period.
- Heatwaves: base period, percentile, minimum duration, gap rule; per event duration and mean, maximum and cumulative intensity; annual counts.
- Waves: frequency band, depth, contour method, return period and sea-state duration. Currents: rotation angle and variance on each axis; ellipse axes, inclination and phase with intervals.

## Pitfalls
- Mixing TEOS-10 and EOS-80 variables (sigma0 against sigma-theta, CT against potential temperature) gives small but systematic offsets; use one throughout.
- Mixed-layer depths from different criteria can differ by tens of metres; compare only within one criterion.
- Heat content relative to 0 °C has no physical meaning on its own; report changes or anomalies over a fixed layer.
- A fixed base period under warming increases heatwave counts over time; state the base period with every count.
- Wave directions are "from" and current directions "toward"; NDBC follows that convention.
- GLORYS and WOA are reanalysis and climatology, not observations; say so when using them as reference profiles.
