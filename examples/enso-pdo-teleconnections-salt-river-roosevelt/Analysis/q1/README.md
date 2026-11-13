# Q1: Do El Niño and La Niña phases and the PDO shift streamflow and precipitation at this gage, and at what lead time?

Places: 09498500. Period: 1980-10-01 to 2023-09-30. Units: US customary.

## Data

- `Data/climate-index_table_1980-10-01_2023-09-30_e6577a` (fetch.climate.index_table), read by step oni
- `Data/climate-index_table_1980-10-01_2023-09-30_56556b` (fetch.climate.index_table), read by step pdo
- `Data/streamflow-daily_09498500_daily_1980-10-01_2023-09-30` (fetch.streamflow.daily), read by step flow
- `Data/climate-daily_precipitation-sum_1980-10-01_2023-09-30_c4159c` (fetch.climate.daily), read by step climate

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| oni | Monthly Oceanic Niño Index (NOAA CPC) | — | `Data/climate-index_table_1980-10-01_2023-09-30_e6577a` |
| pdo | Monthly Pacific Decadal Oscillation index (NOAA NCEI) | — | `Data/climate-index_table_1980-10-01_2023-09-30_56556b` |
| flow | Daily mean discharge and gage drainage area | — | `Data/streamflow-daily_09498500_daily_1980-10-01_2023-09-30` |
| climate | Daily precipitation at the gage | — | `Data/climate-daily_precipitation-sum_1980-10-01_2023-09-30_c4159c` |
| flow_monthly | Monthly mean discharge | data streamflow-daily_09498500_daily_1980-10-01_2023-09-30 | `Analysis/q1/flow_monthly` |
| precip_monthly | Monthly precipitation totals | data climate-daily_precipitation-sum_1980-10-01_2023-09-30_c4159c | `Analysis/q1/precip_monthly` |
| flow_anomaly | Monthly discharge anomalies from the calendar-month means (log space) | flow_monthly | `Analysis/q1/flow_anomaly` |
| precip_anomaly | Monthly precipitation anomalies from the calendar-month means | precip_monthly | `Analysis/q1/precip_anomaly` |
| phases | El Niño, La Niña and neutral episodes (ONI beyond ±0.5 °C for 5 overlapping seasons) | data climate-index_table_1980-10-01_2023-09-30_e6577a | `Analysis/q1/phases` |
| composite | Discharge anomalies composited by ENSO phase, with significance | flow_anomaly, phases | `Analysis/q1/composite` |
| lag_flow_oni | Lagged correlation of discharge anomalies with ONI (0-6 months lead) | data climate-index_table_1980-10-01_2023-09-30_e6577a, flow_anomaly | `Analysis/q1/lag_flow_oni` |
| lag_flow_pdo | Lagged correlation of discharge anomalies with the PDO (0-6 months lead) | data climate-index_table_1980-10-01_2023-09-30_56556b, flow_anomaly | `Analysis/q1/lag_flow_pdo` |
| lag_precip_oni | Lagged correlation of precipitation anomalies with ONI (0-6 months lead) | data climate-index_table_1980-10-01_2023-09-30_e6577a, precip_anomaly | `Analysis/q1/lag_precip_oni` |
| lag_figure | Multi-panel figure comparing places on shared axes | lag_flow_oni, lag_flow_pdo, lag_precip_oni | `Analysis/q1/lag_figure` |
| phase_figure | Multi-panel figure comparing places on shared axes | composite | `Analysis/q1/phase_figure` |
| monthly_figure | Multi-panel figure comparing places on shared axes | flow_monthly, precip_monthly | `Analysis/q1/monthly_figure` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data climate-index_table_1980-10-01_2023-09-30_e6577a, data climate-index_table_1980-10-01_2023-09-30_56556b, data streamflow-daily_09498500_daily_1980-10-01_2023-09-30, data climate-daily_precipitation-sum_1980-10-01_2023-09-30_c4159c | `Analysis/q1/data_overview` |
