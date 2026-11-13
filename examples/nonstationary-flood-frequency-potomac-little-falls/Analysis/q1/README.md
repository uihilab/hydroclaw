# Q1: Are annual flood peaks at this gage non-stationary in time or with temperature, and how do time-varying design floods differ from the stationary Bulletin 17C estimates?

Places: 01646500. Period: 1940-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30` (fetch.streamflow.peaks), read by step peaks
- `Data/climate-daily_temperature-2m-mean_1940-10-01_2024-09-30_0032c4` (fetch.climate.daily), read by step climate

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| peaks | Annual peak discharge for every water year on record | — | `Data/streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30` |
| climate | Daily mean air temperature at the gage (ERA5 via Open-Meteo, 1940 onward) for the covariate | — | `Data/climate-daily_temperature-2m-mean_1940-10-01_2024-09-30_0032c4` |
| temp_annual | Water-year mean temperature as the climate covariate | data climate-daily_temperature-2m-mean_1940-10-01_2024-09-30_0032c4 | `Analysis/q1/temp_annual` |
| stationary | Stationary Bulletin 17C design floods for 2-500 year return periods with 90% confidence limits (the baseline) | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30 | `Analysis/q1/stationary` |
| trend | Monotonic trend and change point in annual peaks (Mann-Kendall, Sen slope, Pettitt) | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30 | `Analysis/q1/trend` |
| ns_time | GEV with location linear in water year, against the stationary GEV by likelihood-ratio test (and log-scale linear in year if that improves the fit); write CSV (date, rl_2, rl_10, rl_100) of effective return levels for each peak year, plus the deviances, parameters and p-values | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30 | `Analysis/q1/ns_time` |
| ns_temp | GEV with location linear in water-year mean temperature, against the stationary GEV by likelihood-ratio test; effective 10- and 100-year floods at the record's 10th, 50th and 90th temperature percentiles | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30, temp_annual | `Analysis/q1/ns_temp` |
| magnification | Flood magnification and recurrence-reduction factors over 10 years from the log-linear trend in peaks (Vogel et al. 2011), and the risk of exceeding the stationary 100-year flood over a 50-year design life | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30 | `Analysis/q1/magnification` |
| fig_curve | Stationary frequency curve with confidence limits and Weibull-plotted peaks | stationary | `Analysis/q1/fig_curve` |
| fig_levels | Annual peaks with the time-varying 10- and 100-year floods | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30, ns_time | `Analysis/q1/fig_levels` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data streamflow-peaks_01646500_peaks_1940-10-01_2024-09-30, data climate-daily_temperature-2m-mean_1940-10-01_2024-09-30_0032c4 | `Analysis/q1/data_overview` |
