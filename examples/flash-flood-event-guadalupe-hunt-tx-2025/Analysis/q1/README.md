# Q1: How extreme was this flash flood at the gage: how fast and how high did it rise, how rare was the rain that caused it against NOAA Atlas 14 and flash flood guidance, how long was the river above NWS flood categories, and what was reported?

Places: 08165300, 08165500, 08166000, 08166140, 08166200, 08166250, south_fork_hunt, hunt_ingram, ingram_kerrville, kerrville_center_point. Period: 2025-06-03 to 2025-07-10. Units: US customary.

## Data

- `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b86a0d` (fetch.streamflow.instantaneous), read by step q_iv
- `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_adb5d7` (fetch.streamflow.instantaneous), read by step stage_iv
- `Data/site-metadata_08165500_daily` (fetch.site.metadata), read by step site_info
- `Data/radar-grids_multisensor-qpe-01h-pass2-00.00_2025-06-03_2025-07-10_af7000` (fetch.radar.grids), read by step qpe
- `Data/precipitation-frequency_2289ee` (fetch.precipitation.frequency), read by step atlas14
- `Data/flash_flood_guidance_525474` (fetch.flash_flood_guidance), read by step ffg
- `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b7c739` (fetch.streamflow.instantaneous), read by step p_gage
- `Data/flood-thresholds_08165500` (fetch.flood.thresholds), read by step categories
- `Data/storm_reports_2025-06-03_2025-07-10_15c85b` (fetch.storm_reports), read by step reports
- `Data/streamflow-daily_08165500_daily_b86a0d` (fetch.streamflow.daily), read by step q_daily

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| q_iv | Instantaneous discharge at the gage over the event window (USGS continuous values, UTC, m3/s) | — | `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b86a0d` |
| stage_iv | Instantaneous gage height over the event window (UTC, m) | — | `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_adb5d7` |
| basin | Drainage basin upstream of the gage (NLDI) as GeoJSON, for the radar box and the basin average | — | `Analysis/q1/basin` |
| site_info | Gage metadata and drainage area (km2) for unit peak discharge | — | `Data/site-metadata_08165500_daily` |
| qpe | MRMS MultiSensor QPE Pass 2 hourly accumulations over the basin box for the event window (AWS open data, 0.01 degree) | basin | `Data/radar-grids_multisensor-qpe-01h-pass2-00.00_2025-06-03_2025-07-10_af7000` |
| qpe_basin | Basin-average hourly MRMS QPE: mean of the 0.01-degree cells whose centres fall in the basin polygon, cos(latitude) weighted, at the native hourly step | data radar-grids_multisensor-qpe-01h-pass2-00.00_2025-06-03_2025-07-10_af7000, basin | `Analysis/q1/qpe_basin` |
| atlas14 | NOAA Atlas 14 partial-duration depths at the gage (PFDS), 5 minutes to 60 days, 1 to 1000 years, with 90% bounds | — | `Data/precipitation-frequency_2289ee` |
| ffg | RFC flash flood guidance (1, 3, 6, 12, 24 h) at the gage for the issuance in effect at the start of the event window | — | `Data/flash_flood_guidance_525474` |
| ari_basin | Maximum 1- to 24-hour basin-average MRMS accumulations and their recurrence intervals against the Atlas 14 point table (no areal reduction factor, so the ARI is a lower bound) | data precipitation-frequency_2289ee, qpe_basin | `Analysis/q1/ari_basin` |
| ffg_basin | Ratio of the maximum 1-, 3- and 6-hour basin-average accumulations to flash flood guidance | data flash_flood_guidance_525474, qpe_basin | `Analysis/q1/ffg_basin` |
| p_gage | Rainfall measured at the gage (USGS parameter 00045), where the gage has a rain gauge; optional because most gages do not | — | `Data/streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b7c739` |
| ari_gage | Maximum 1- to 24-hour sliding accumulations of the gage's own rainfall and their recurrence intervals against Atlas 14 at the gage; optional, needs the gage rain gauge | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b7c739, data precipitation-frequency_2289ee | `Analysis/q1/ari_gage` |
| ffg_gage | Ratio of the gage's maximum 1-, 3- and 6-hour rainfall to flash flood guidance; optional, needs the gage rain gauge | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b7c739, data flash_flood_guidance_525474 | `Analysis/q1/ffg_gage` |
| events | Flood events in the window with rise time, rate of rise, unit peak discharge, Saharia flashiness and lag from the basin-rainfall centroid to the peak | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b86a0d, data site-metadata_08165500_daily, qpe_basin | `Analysis/q1/events` |
| categories | NWS flood categories (action, minor, moderate, major stage and flow) of the forecast point at the gage (NWPS, looked up by the USGS site number) | — | `Data/flood-thresholds_08165500` |
| stage_exceed | Onset, duration above and time to peak for each NWS flood category | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_adb5d7, data flood-thresholds_08165500 | `Analysis/q1/stage_exceed` |
| reports | NCEI Storm Events flash-flood reports over the event window (times converted to UTC) | — | `Data/storm_reports_2025-06-03_2025-07-10_15c85b` |
| reports_match | Storm reports inside the basin and within 6 hours before an event start to its end, matched to the gauged events | data storm_reports_2025-06-03_2025-07-10_15c85b, events, basin | `Analysis/q1/reports_match` |
| q_daily | Daily mean discharge for the gage's record, for the Richards-Baker flashiness index | — | `Data/streamflow-daily_08165500_daily_b86a0d` |
| flashiness | Richards-Baker flashiness index of the daily record, overall and by water year | data streamflow-daily_08165500_daily_b86a0d | `Analysis/q1/flashiness` |
| fig_q | Instantaneous discharge over the event | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b86a0d | `Analysis/q1/fig_q` |
| fig_stage | Instantaneous gage height over the event | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_adb5d7 | `Analysis/q1/fig_stage` |
| fig_rain | Basin-average hourly MRMS rainfall over the event | qpe_basin | `Analysis/q1/fig_rain` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b86a0d, data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_adb5d7, data site-metadata_08165500_daily, data radar-grids_multisensor-qpe-01h-pass2-00.00_2025-06-03_2025-07-10_af7000, data precipitation-frequency_2289ee, data flash_flood_guidance_525474, data streamflow-instantaneous_08165500_2025-06-03_2025-07-10_b7c739, data flood-thresholds_08165500, data storm_reports_2025-06-03_2025-07-10_15c85b, data streamflow-daily_08165500_daily_b86a0d | `Analysis/q1/data_overview` |
