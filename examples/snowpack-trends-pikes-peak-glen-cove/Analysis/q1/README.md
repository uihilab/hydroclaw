# Q1: How have peak snow water equivalent, its date and the melt rate changed at this snow station?

Places: 1057:CO:SNTL, 07103700. Period: 2004-10-01 to 2026-09-30. Units: US customary.

## Data

- `Data/snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74` (fetch.snow.station), read by step swe
- `Data/streamflow-daily_07103700_daily` (fetch.streamflow.daily), read by step flow

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| swe | Daily SNOTEL snow water equivalent, precipitation and temperature (station triplet, e.g. 1050:CO:SNTL) | — | `Data/snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74` |
| metrics | Water-year snowpack metrics; write CSV (date = end of water year, peak_swe_mm, peak_doy, melt_out_doy, melt_rate_mm_day) | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74 | `Analysis/q1/metrics` |
| trend_peak | Trend in peak SWE | metrics | `Analysis/q1/trend_peak` |
| trend_timing | Trend in the date of peak SWE | metrics | `Analysis/q1/trend_timing` |
| trend_melt | Trend in the melt rate | metrics | `Analysis/q1/trend_melt` |
| flow | Daily values at a gage (discharge by default; stage with parameter_code 00065) | — | `Data/streamflow-daily_07103700_daily` |
| snowfall_frac | Snowfall fraction of precipitation per water year | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74 | `Analysis/q1/snowfall_frac` |
| snow_drought | Warm and dry snow drought per water year from SWE and precipitation percentiles | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74 | `Analysis/q1/snow_drought` |
| rain_on_snow | Rain-on-snow days from precipitation, temperature and SWE | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74 | `Analysis/q1/rain_on_snow` |
| snow_flow_lag | Lag from peak SWE to the mean date of high flows per water year | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74, data streamflow-daily_07103700_daily | `Analysis/q1/snow_flow_lag` |
| flow_timing | Annual streamflow timing (centre of volume, spring pulse onset) | data streamflow-daily_07103700_daily | `Analysis/q1/flow_timing` |
| trend_max_melt | Monotonic trend test and slope | metrics | `Analysis/q1/trend_max_melt` |
| trend_season_len | Monotonic trend test and slope | metrics | `Analysis/q1/trend_season_len` |
| trend_sfe_frac | Monotonic trend test and slope | snowfall_frac | `Analysis/q1/trend_sfe_frac` |
| fig_swe_regime | Multi-panel figure comparing places on shared axes | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74, metrics | `Analysis/q1/fig_swe_regime` |
| fig_melt_attribution | Multi-panel figure comparing places on shared axes | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74, data streamflow-daily_07103700_daily, metrics, snowfall_frac, snow_drought, rain_on_snow, snow_flow_lag, flow_timing | `Analysis/q1/fig_melt_attribution` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data snow-station_1057-co-sntl_2004-10-01_2026-09-30_a35e74, data streamflow-daily_07103700_daily | `Analysis/q1/data_overview` |
