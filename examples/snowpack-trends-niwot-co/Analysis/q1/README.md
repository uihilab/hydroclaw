# Q1: How have peak snow water equivalent, its date and the melt rate changed at this snow station?

Places: 663:CO:SNTL. Period: 1991-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74` (fetch.snow.station), read by step swe

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| swe | Daily SNOTEL snow water equivalent, precipitation and temperature (station triplet, e.g. 1050:CO:SNTL) | — | `Data/snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74` |
| metrics | Water-year snowpack metrics; write CSV (date = end of water year, peak_swe_mm, peak_doy, melt_out_doy, melt_rate_mm_day) | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74, quality, range_flags | `Analysis/q1/metrics` |
| trend_peak | Trend in peak SWE | metrics, acf_peak | `Analysis/q1/trend_peak` |
| trend_timing | Trend in the date of peak SWE | metrics, acf_timing | `Analysis/q1/trend_timing` |
| trend_melt | Trend in the melt rate | metrics, acf_melt | `Analysis/q1/trend_melt` |
| fig_peak | Peak SWE by water year | metrics | `Analysis/q1/fig_peak` |
| quality | Record length, missing fraction and gaps | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74 | `Analysis/q1/quality` |
| range_flags | Range, spike and flat-line checks with flags | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74 | `Analysis/q1/range_flags` |
| acf_peak | Autocorrelation function and Ljung-Box test | metrics | `Analysis/q1/acf_peak` |
| acf_timing | Autocorrelation function and Ljung-Box test | metrics | `Analysis/q1/acf_timing` |
| acf_melt | Autocorrelation function and Ljung-Box test | metrics | `Analysis/q1/acf_melt` |
| bootstrap_peak | Bootstrap confidence intervals for a statistic (iid or block) | metrics | `Analysis/q1/bootstrap_peak` |
| bootstrap_timing | Bootstrap confidence intervals for a statistic (iid or block) | metrics | `Analysis/q1/bootstrap_timing` |
| bootstrap_melt | Bootstrap confidence intervals for a statistic (iid or block) | metrics | `Analysis/q1/bootstrap_melt` |
| fig_daily | Time-series figure | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74, range_flags | `Analysis/q1/fig_daily` |
| fig_seasonal | Time-series figure | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74, range_flags | `Analysis/q1/fig_seasonal` |
| fig_trend_peak | Time-series figure | metrics, trend_peak, bootstrap_peak | `Analysis/q1/fig_trend_peak` |
| fig_trend_timing | Time-series figure | metrics, trend_timing, bootstrap_timing | `Analysis/q1/fig_trend_timing` |
| fig_trend_melt | Time-series figure | metrics, trend_melt, bootstrap_melt | `Analysis/q1/fig_trend_melt` |
| publication_map | Time-series figure | — | `Analysis/q1/publication_map` |
| publication_coverage | Time-series figure | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74 | `Analysis/q1/publication_coverage` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data snow-station_663-co-sntl_1991-10-01_2024-09-30_a35e74 | `Analysis/q1/data_overview` |
