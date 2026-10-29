---
name: hydro-tides-sea-level
description: Use for tide-gauge work: tidal harmonic analysis and prediction, tidal datums, skew surge, sea-level rates, acceleration and land motion, extreme still-water levels, high-tide flooding and sea-level rise scenarios.
---

# Tides and Sea Level

## Tools
- Data: `fetch.coops` (`noaa-coops-water-level-hourly`, `noaa-coops-msl-monthly`, `noaa-coops-predictions`, `noaa-coops-datums`, `noaa-coops-harmonic-constituents`, `noaa-coops-sea-level-trends`); `fetch.uhslc_erddap` (`uhslc-research-quality-hourly`, `uhslc-fast-delivery-hourly`); `fetch.psmsl` (`psmsl-rlr-monthly`, `psmsl-rlr-annual`); `fetch.ocean_http` (`noaa-slr-scenarios-2022`, `ngl-gnss-midas-velocities`); `fetch.copernicus_marine` (`cmems-altimetry-l4-sla`, needs stored Copernicus Marine credentials). Pressure for the barometric correction: `era5-hourly` or `era5-monthly`, then `transform.point_extract`.
- Tides: `tide.harmonic_analysis` (params `latitude`, `constituents`, `rayleigh`, `nodal`, `robust`) → `tide.prediction` → `transform.difference` (non-tidal residual) or `tide.skew_surge` → `tide.surge_dependence`. Sub-tidal series: `tide.lowpass`. Datums: `tide.datums` (`epoch_start`, `epoch_end`).
- Sea-level change: monthly means (`transform.resample`) → `trend.linear_ar` for the relative rate; `sealevel.acceleration`; `sealevel.vlm.estimate` → `sealevel.vlm.adjust`; `sealevel.inverse_barometer`.
- Extremes and flooding: `sealevel.extremes.still_water` (params `exceedance_probabilities`, `epoch_year`, `reference_datum`), `sealevel.extremes.joint_tide_surge`; generic `transform.block_maxima` → `extremes.block_maxima.return_levels` or `transform.peaks_over_threshold` → `extremes.pot.return_levels`, `extremes.nonstationary`. Flood days: `sealevel.htf_days`. Projections: `sealevel.scenarios.local`.
- Sequence: `find_tools "tidal harmonic analysis"` (or "sea level trend", "high tide flooding") → `plan_study` with `goal {capability: "tide.harmonic_analysis"}` → `run_plan`. No validated compute skill covers this domain yet; methods run through `hydro run_method` with the `method_id`; `hydro describe_capability` lists packages and references.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| UTide (`harmonic.utide`, `prediction.utide`) | Default; gappy or irregular records, robust fit, Monte Carlo intervals | Codiga2011 |
| T_TIDE style (`harmonic.t_tide`, `prediction.t_tide`, oce) | R workflows; records up to about a year with inferred constituents | Pawlowicz2002, Kelley2018 |
| TideHarmonics (`harmonic.tideharmonics`, `prediction.tideharmonics`) | Multi-year records, many constituents, nodal corrections through time | Stephenson2017TideHarmonics |
| hatyan (`harmonic.hatyan`) | Fixed constituent set analysed per year (Dutch practice) | Deltares2024hatyan, Schureman1958 |
| Published constants (`prediction.noaa_harmonic`) | Prediction at a CO-OPS station from `noaa-coops-harmonic-constituents` | Schureman1958 |
| Godin or Lanczos low-pass (`lowpass.godin`, `lowpass.lanczos`) | Sub-tidal level; Lanczos when a sharp cutoff (about 40 h) matters | PughWoodworth2014, Duchon1979 |
| First reduction (`datums.noaa_first_reduction`) | MHHW to MLLW from a 19-year record over the 1983–2001 epoch | NOAA2003datums |
| Skew surge (`skew_surge.williams2016`), Kendall test (`surge_dependence.kendall`) | Surge free of tidal phase errors; test tide-surge independence | Williams2016 |
| GLS with AR(1) errors (`trend.gls_ar1`) | Relative linear rate with a confidence interval | Zervas2009sltrends |
| Quadratic GLS (`acceleration.quadratic_gls`) or OLS (`acceleration.quadratic_ols`) | Acceleration from monthly means (GLS) or annual means (OLS) | HoustonDean2011, ChurchWhite2011 |
| GNSS (`vlm.gnss_midas`) or gauge minus altimetry (`vlm.tg_minus_altimetry`); `vlm_adjust.geocentric` | GNSS station within the radius; otherwise altimetry since 1993 | Blewitt2016, Blewitt2018, WoppelmannMarcos2016 |
| Barometric regression (`ib.regression`) | Remove the pressure response; compare with −1 cm hPa-1 | PughWoodworth2014 |
| NOAA EPL (`still_water.noaa_epl`) or r-largest (`still_water.r_largest`) | U.S. gauges and comparison with NOAA levels; short records (r-largest) | Zervas2013, Smith1986, Haigh2010 |
| High-tide flood days (`htf.noaa_derived`, `htf.local_threshold`) | Derived threshold 0.04 GT + 0.50 m above MHHW, or a local NWS threshold | Sweet2018 |
| Scenarios (`scenarios.sweet2022`, `scenarios.observation_extrapolation`) | Interagency scenarios at a gauge; observation-based path to 2050 | Sweet2022 |

No tool yet: Doodson X0 filter (`lowpass.doodson_x0`), datums by simultaneous comparison (`datums.simultaneous_comparison`), static inverse barometer (`ib.static`), and both joint-probability methods (`joint.jpm`, `joint.ssjpm`), so `sealevel.extremes.joint_tide_surge` cannot run. Follow step 4 of CLAUDE.md.

## Data and checks
- `sea_level` in m relative to a stated datum. CO-OPS requests use metric units and GMT; hourly levels default to MSL and monthly means to station datum (STND). Convert to one datum before differencing or comparing.
- `tidal_record_length`: about 29 days for M2 and S2, one year for Sa and Ssa, 18.6 years to resolve nodal terms; `tidal_datum_epoch`: 19 years on the 1983–2001 epoch. Both are tested by `qaqc.completeness`; `equally_spaced` holds for hourly input.
- `tide_surge_independent` is tested by `tide.surge_dependence`; run it before any joint-probability or convolution result.
- Rates and acceleration: `min_length_30`, `normal_residuals`; land motion: `min_length_20`; still-water levels: `stationary`, `independent`, `min_length_20`, `fitted_distribution` (diagnostics `trend.monotonic`, `stats.autocorrelation`, `stats.goodness_of_fit`).
- Screen for spikes and datum jumps with `qaqc.range` and `changepoint.single`; PSMSL RLR uses −99999 for missing and carries flag columns.

## Reporting
- Harmonics: constituent, amplitude, Greenwich phase with intervals and signal-to-noise ratio, record period, latitude, nodal setting.
- Rates in mm yr-1 with 95 % intervals, period and datum, stated as relative or geocentric, with the land-motion source and its uncertainty.
- Extremes: exceedance-probability levels (e.g. 99, 50, 10, 1 %) with intervals, epoch year and reference datum (MHHW); flood days per meteorological year (May–April) with the threshold and how it was set.
- Scenarios: name, quantile, baseline (year 2000) and any offset to observed mean sea level. Methods text comes from the run record.

## Pitfalls
- Greenwich phase is time-zone dependent; compare phases only with input in UTC (GMT) and the same convention as the published constants.
- Trends over short windows alias the 18.6-year nodal cycle and interannual variability; give the period with every rate.
- Detided residuals carry tide-surge interaction and small timing errors near high water; skew surge avoids them.
- Hourly heights miss peaks between hours; 6-minute data (`product=water_level`) give higher maxima.
- Gauge rates are relative; adding land motion gives a geocentric rate but does not remove ocean dynamic signals.
- `sealevel.htf_days` and still-water levels depend on MHHW from `noaa-coops-datums`; a datum from another epoch shifts every count.
