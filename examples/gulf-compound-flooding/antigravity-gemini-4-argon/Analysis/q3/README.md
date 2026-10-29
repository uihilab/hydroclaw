# Q3: How large are storm-surge extremes in Apalachicola Bay (NOAA tide gauge 8728690), and how often do high surge and high Apalachicola River discharge (USGS gage 02359170 near Sumatra) occur together?

Places: 8728690, 02359170. Period: 1990-01-01 to 2023-12-31. Units: US customary.

## Data

- `Data/coops_8728690_hourly-height_1990-01-01_2023-12-31_7a1107` (fetch.coops), read by step water_level
- `Data/coops_8728690_predictions_1990-01-01_2023-12-31_7a1107` (fetch.coops), read by step tide
- `Data/streamflow-daily_02359170_daily_1990-01-01_2023-12-31` (fetch.streamflow.daily), read by step flow
- `Data/storm_tracks_1990-01-01_2023-12-31_c7628f` (fetch.storm_tracks), read by step storms

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| water_level | Hourly water levels at the NOAA tide gauge, MSL datum; write CSV (date, water_level_m) | — | `Data/coops_8728690_hourly-height_1990-01-01_2023-12-31_7a1107` |
| tide | Hourly astronomical tide predictions at the same gauge, MSL datum; write CSV (date, prediction_m) | — | `Data/coops_8728690_predictions_1990-01-01_2023-12-31_7a1107` |
| surge | Skew surge of each tidal cycle; write CSV (date, skew_surge_m, tidal_prediction_m) | data coops_8728690_hourly-height_1990-01-01_2023-12-31_7a1107, data coops_8728690_predictions_1990-01-01_2023-12-31_7a1107 | `Analysis/q3/surge` |
| annual_max | Annual maximum skew surge (years with < 90% coverage excluded); write CSV (year, date, skew_surge_m, coverage) | surge | `Analysis/q3/annual_max` |
| surge_levels | GEV return levels of skew surge with profile-likelihood limits; write CSV (return_period_years, return_level_m, ci_low_m, ci_high_m) | annual_max | `Analysis/q3/surge_levels` |
| flow | Daily mean discharge (CSV date, flow_cfs) and gage drainage area | — | `Data/streamflow-daily_02359170_daily_1990-01-01_2023-12-31` |
| pairs | Daily maximum skew surge paired with daily discharge on common dates; write CSV (date, skew_surge_m, flow_cfs) | data streamflow-daily_02359170_daily_1990-01-01_2023-12-31, surge | `Analysis/q3/pairs` |
| dependence | Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles | pairs | `Analysis/q3/dependence` |
| joint | Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods | pairs | `Analysis/q3/joint` |
| lags | Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive); write CSV (lag_days, r, ci_low, ci_high) | pairs | `Analysis/q3/lags` |
| chi_curve | Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals; write CSV (u, chi, chi_low, chi_high, chibar, chibar_low, chibar_high) | pairs | `Analysis/q3/chi_curve` |
| storms | Atlantic tropical cyclone best tracks (HURDAT2) for the study period; write CSV (storm_id, name, time, lat, lon, max_wind_kt, min_pressure_mb) | — | `Data/storm_tracks_1990-01-01_2023-12-31_c7628f` |
| events | Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days; write CSV (date, kind, skew_surge_m, flow_cfs, storm, distance_km, max_wind_kt) | data storm_tracks_1990-01-01_2023-12-31_c7628f, pairs, annual_max | `Analysis/q3/events` |
| seasonality | Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles); write CSV (month, surge_days, flow_days, compound_days) | pairs | `Analysis/q3/seasonality` |
