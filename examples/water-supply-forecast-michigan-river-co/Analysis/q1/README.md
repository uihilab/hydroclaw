# Q1: How much water will this river deliver between April and July, given the snowpack and precipitation on 1 April, and how skilful is that forecast in past years?

Places: 551:CO:SNTL, 565:CO:SNTL, 06614800. Period: 1990-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/snow-station_551-co-sntl_1990-10-01_2024-09-30_3fa158` (fetch.snow.station), read by step snow1
- `Data/snow-station_565-co-sntl_1990-10-01_2024-09-30_3fa158` (fetch.snow.station), read by step snow2
- `Data/streamflow-daily_06614800_daily_1990-10-01_2024-09-30` (fetch.streamflow.daily), read by step flow

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| snow1 | Daily SNOTEL SWE and accumulated precipitation at the first predictor station (station triplet) | — | `Data/snow-station_551-co-sntl_1990-10-01_2024-09-30_3fa158` |
| snow2 | Daily SNOTEL SWE and accumulated precipitation at the second predictor station | — | `Data/snow-station_565-co-sntl_1990-10-01_2024-09-30_3fa158` |
| flow | Daily discharge at the forecast point (natural or naturalized flow) | — | `Data/streamflow-daily_06614800_daily_1990-10-01_2024-09-30` |
| forecast | Principal-components regression of April-July volume on 1 April SWE and water-year-to-date precipitation (Garen 1992), components by leave-one-out RMSE, jackknife hindcasts and exceedance quantiles | data snow-station_551-co-sntl_1990-10-01_2024-09-30_3fa158, data snow-station_565-co-sntl_1990-10-01_2024-09-30_3fa158, data streamflow-daily_06614800_daily_1990-10-01_2024-09-30 | `Analysis/q1/forecast` |
| trend_volume | Trend in observed April-July volume | forecast | `Analysis/q1/trend_volume` |
| fig_hindcast | Observed April-July volume against leave-one-out hindcasts | forecast | `Analysis/q1/fig_hindcast` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data snow-station_551-co-sntl_1990-10-01_2024-09-30_3fa158, data snow-station_565-co-sntl_1990-10-01_2024-09-30_3fa158, data streamflow-daily_06614800_daily_1990-10-01_2024-09-30 | `Analysis/q1/data_overview` |
