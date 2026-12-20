# Expert audit of the independent plan evaluator

Run: `fixed`. 50 plans drawn at random, stratified by configuration and by the evaluator's verdict (hidden here).
For each plan, judge whether every step receives scientifically compatible input (role, time step, spatial support, variables) and mark **one** box. Add a note when unsure.

## 1. Goal `waterquality.flow_normalized` (variables: discharge)
- `fetch_usgs_nwis_iv_discharge`: usgs-nwis-iv-discharge
- `fetch_usgs_nwis_daily_discharge`: usgs-nwis-daily-discharge
- `waterquality_flow_normalized`: waterquality.flow_normalized -> `series<annual,point>[discharge,constituent_load]:prediction`  (inputs: file={steps.fetch_usgs_nwis_iv_discharge.output_file}, flow={steps.fetch_usgs_nwis_daily_discharge.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 2. Goal `urban.hydrograph.convolution`
- `fetch_nclimdiv`: nclimdiv
- `runoff_curve_number`: urban.runoff.curve_number -> `series<monthly,region>[runoff]:simulated`  (inputs: file={steps.fetch_nclimdiv.output_file})
- `fetch_camels_us_attributes`: camels-us-attributes
- `unit_hydrograph_synthetic`: urban.unit_hydrograph.synthetic -> `table<static,*>[unit_hydrograph_ordinate]:parameters`  (inputs: site={steps.fetch_camels_us_attributes.output_file}, tc={steps.fetch_camels_us_attributes.output_file})
- `stats_field_significance`: stats.field_significance -> `table<static,*>[unit_hydrograph_ordinate]:mask`  (inputs: file={steps.unit_hydrograph_synthetic.output_file})
- `hydrograph_convolution`: urban.hydrograph.convolution -> `series<monthly,region>[discharge]:simulated`  (inputs: file={steps.runoff_curve_number.output_file}, uh={steps.stats_field_significance.summary})

- [ ] compatible   - [ ] incompatible   - note: 

## 3. Goal `forecast.skill.lead_time`
- `groundwater_stream_depletion`: groundwater.stream_depletion -> `series<daily,point>[discharge]:prediction`
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `skill_lead_time`: forecast.skill.lead_time -> `table<static,point>[discharge]:metrics`  (inputs: file={steps.groundwater_stream_depletion.output_file}, observed={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 4. Goal `radar.qpe.accumulate`
- `fetch_mrms_preciprate`: mrms-preciprate
- `qpe_accumulate`: radar.qpe.accumulate -> `grid<hourly,grid>[precipitation]`  (inputs: path={steps.fetch_mrms_preciprate.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 5. Goal `dependence.lagged_correlation` (variables: discharge, precipitation)
- `fetch_usgs_nwis_daily_discharge`: usgs-nwis-daily-discharge
- `fetch_ghcnd`: ghcnd
- `dependence_lagged_correlation`: dependence.lagged_correlation -> `table<static,point>[discharge,precipitation]:correlation`  (inputs: file={steps.fetch_usgs_nwis_daily_discharge.output_file}, other={steps.fetch_ghcnd.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 6. Goal `rs.index.ndwi`
- `fetch_landsat_c2_l2`: landsat-c2-l2
- `index_ndwi`: rs.index.ndwi -> `grid<instant,grid>[ndwi]:index`  (inputs: path={steps.fetch_landsat_c2_l2.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 7. Goal `frequency.regional.growth_curve` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `regional_growth_curve`: frequency.regional.growth_curve -> `table<static,stations>[discharge]:return_levels`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 8. Goal `figure.waterquality` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `figure_waterquality`: figure.waterquality -> `figure<static,point>[]`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file}, flow={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 9. Goal `drought.index.pdsi`
- `fetch_agrimet`: agrimet
- `index_pdsi`: drought.index.pdsi -> `series<monthly,stations>[drought_index]:index`  (inputs: file={steps.fetch_agrimet.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 10. Goal `rs.gapfill.cloud` (variables: discharge)
- `fetch_usgs_nwis_daily_discharge`: usgs-nwis-daily-discharge
- `spatial_interpolation`: spatial.interpolation -> `grid<daily,grid>[discharge]`  (inputs: file={steps.fetch_usgs_nwis_daily_discharge.output_file})
- `gapfill_cloud`: rs.gapfill.cloud -> `grid<daily,grid>[discharge]:filled`  (inputs: path={steps.spatial_interpolation.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 11. Goal `extremes.multivariate` (variables: discharge, precipitation)
- `fetch_usgs_nwis_daily_discharge`: usgs-nwis-daily-discharge
- `fetch_open_meteo_archive`: open-meteo-archive
- `transform_align`: transform.align -> `series<daily,point>[discharge,precipitation]`  (inputs: file={steps.fetch_usgs_nwis_daily_discharge.output_file}, other={steps.fetch_open_meteo_archive.output_file})
- `extremes_multivariate`: extremes.multivariate -> `table<static,point>[discharge,precipitation]:dependence`  (inputs: file={steps.transform_align.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 12. Goal `streamflow.fdc`
- `fetch_ghcnd`: ghcnd
- `streamflow_fdc`: streamflow.fdc -> `table<static,stations>[discharge]:quantiles`  (inputs: file={steps.fetch_ghcnd.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 13. Goal `ngen.realization`
- `fetch_nextgen_hydrofabric_v22`: nextgen-hydrofabric-v22
- `fetch_aorc_v1_1_1km`: aorc-v1-1-1km
- `ngen_realization`: ngen.realization -> `model<static,basin>[discharge]:parameters`  (inputs: hydrofabric={steps.fetch_nextgen_hydrofabric_v22.output_file}, forcing={steps.fetch_aorc_v1_1_1km.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 14. Goal `teleconnection.index.enso`
- `fetch_noaa_ersst_v5`: noaa-ersst-v5
- `index_enso`: teleconnection.index.enso -> `series<monthly,region>[climate_index]:index`  (inputs: path={steps.fetch_noaa_ersst_v5.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 15. Goal `drought.index.spei`
- `fetch_nclimdiv`: nclimdiv
- `index_spei`: drought.index.spei -> `series<monthly,region>[drought_index]:index`  (inputs: file={steps.fetch_nclimdiv.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 16. Goal `tide.surge_dependence`
- `fetch_noaa_coops_water_level_hourly`: noaa-coops-water-level-hourly
- `tide_skew_surge`: tide.skew_surge -> `series<event,point>[skew_surge,tidal_prediction]`  (inputs: file={steps.fetch_noaa_coops_water_level_hourly.output_file}, prediction={steps.fetch_noaa_coops_water_level_hourly.output_file})
- `tide_surge_dependence`: tide.surge_dependence -> `table<static,point>[skew_surge]:correlation`  (inputs: file={steps.tide_skew_surge.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 17. Goal `stats.quantile_regression` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `stats_quantile_regression`: stats.quantile_regression -> `table<static,point>[discharge]:trend`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 18. Goal `groundwater.storage_change`
- `fetch_usgs_groundwater_field_area`: usgs-groundwater-field-area
- `spatial_interpolation`: spatial.interpolation -> `grid<*,grid>[groundwater_level]`  (inputs: file={steps.fetch_usgs_groundwater_field_area.output_file})
- `groundwater_storage_change`: groundwater.storage_change -> `series<annual,region>[groundwater_storage]`  (inputs: path={steps.spatial_interpolation.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 19. Goal `stats.unit_root` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `stats_unit_root`: stats.unit_root -> `table<static,*>[discharge]:metrics`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 20. Goal `fetch.flash_flood_guidance`
- `fetch_flash_flood_guidance`: fetch.flash_flood_guidance -> `*<*,*>[flash_flood_guidance]`

- [ ] compatible   - [ ] incompatible   - note: 

## 21. Goal `frequency.regional.heterogeneity` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `regional_heterogeneity`: frequency.regional.heterogeneity -> `table<static,region>[discharge]:metrics`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 22. Goal `fetch.hydrofabric`
- `fetch_hydrofabric`: fetch.hydrofabric -> `geometry<static,basin>[]`

- [ ] compatible   - [ ] incompatible   - note: 

## 23. Goal `urban.runoff.curve_number`
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `runoff_curve_number`: urban.runoff.curve_number -> `series<*,*>[runoff]:simulated`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 24. Goal `multivariate.clustering`
- `fetch_noaa_atlas14_pfds`: noaa-atlas14-pfds
- `multivariate_clustering`: multivariate.clustering -> `table<static,point>[]:mask`  (inputs: file={steps.fetch_noaa_atlas14_pfds.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 25. Goal `geo.reproject.raster` (variables: discharge)
- `fetch_nws_nwps_gauges`: nws-nwps-gauges
- `spatial_interpolation`: spatial.interpolation -> `grid<static,grid>[discharge]`  (inputs: file={steps.fetch_nws_nwps_gauges.output_file})
- `reproject_raster`: geo.reproject.raster -> `grid<static,grid>[discharge]`  (inputs: path={steps.spatial_interpolation.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 26. Goal `figure.seasonal` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `figure_seasonal`: figure.seasonal -> `figure<static,*>[]`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 27. Goal `frozen.stefan_depth`
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `frozen_stefan_depth`: frozen.stefan_depth -> `series<annual,point>[frost_depth,active_layer_thickness]:prediction`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 28. Goal `dependence.lagged_correlation` (variables: discharge, precipitation)
- `fetch_usgs_nwis_daily_discharge`: usgs-nwis-daily-discharge
- `fetch_ghcnd`: ghcnd
- `dependence_lagged_correlation`: dependence.lagged_correlation -> `table<static,point>[discharge,precipitation]:correlation`  (inputs: file={steps.fetch_usgs_nwis_daily_discharge.output_file}, other={steps.fetch_ghcnd.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 29. Goal `waterquality.censored.summary` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `censored_summary`: waterquality.censored.summary -> `table<static,*>[discharge]:quantiles`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 30. Goal `sealevel.extremes.joint_tide_surge`
- `fetch_noaa_coops_water_level_hourly`: noaa-coops-water-level-hourly
- `extremes_joint_tide_surge`: sealevel.extremes.joint_tide_surge -> `table<static,point>[sea_level]:return_levels`  (inputs: file={steps.fetch_noaa_coops_water_level_hourly.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 31. Goal `spectral.coherence` (variables: discharge, precipitation)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `spectral_coherence`: spectral.coherence -> `table<static,*>[discharge,precipitation]:spectrum`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file}, other={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 32. Goal `et.actual.complementary`
- `fetch_open_meteo_archive`: open-meteo-archive
- `actual_complementary`: et.actual.complementary -> `series<daily,point>[evapotranspiration]`  (inputs: file={steps.fetch_open_meteo_archive.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 33. Goal `frequency.flood.nonstationary`
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `flood_nonstationary`: frequency.flood.nonstationary -> `table<static,*>[discharge]:return_levels`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 34. Goal `fetch.geo.hydrography`
- `geo_hydrography`: fetch.geo.hydrography -> `geometry<static,region>[]`

- [ ] compatible   - [ ] incompatible   - note: 

## 35. Goal `fetch.climate.station`
- `climate_station`: fetch.climate.station -> `series<*,*>[]`

- [ ] compatible   - [ ] incompatible   - note: 

## 36. Goal `groundwater.hydrograph_model`
- `fetch_usgs_nwis_groundwater_daily`: usgs-nwis-groundwater-daily
- `fetch_agrimet`: agrimet
- `groundwater_hydrograph_model`: groundwater.hydrograph_model -> `series<daily,point>[groundwater_level]:simulated`  (inputs: file={steps.fetch_usgs_nwis_groundwater_daily.output_file}, stresses={steps.fetch_agrimet.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 37. Goal `climate.indices`
- `fetch_study_scope`: study-scope
- `climate_indices`: climate.indices -> `geometry<annual,*>[climate_extreme_index]:index`  (inputs: file={steps.fetch_study_scope.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 38. Goal `transform.anomaly` (variables: discharge)
- `fetch_nws_nwps_gauges`: nws-nwps-gauges
- `transform_anomaly`: transform.anomaly -> `table<static,*>[discharge]:anomaly`  (inputs: file={steps.fetch_nws_nwps_gauges.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 39. Goal `urban.time_of_concentration`
- `fetch_camels_us_attributes`: camels-us-attributes
- `urban_time_of_concentration`: urban.time_of_concentration -> `table<static,*>[time_of_concentration]:attributes`  (inputs: file={steps.fetch_camels_us_attributes.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 40. Goal `timeseries.arima` (variables: discharge)
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `timeseries_arima`: timeseries.arima -> `series<annual,point>[discharge]:prediction`  (inputs: file={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 41. Goal `transform.point_extract` (variables: discharge)
- `fetch_nws_nwps_gauges`: nws-nwps-gauges
- `spatial_interpolation`: spatial.interpolation -> `grid<static,grid>[discharge]`  (inputs: file={steps.fetch_nws_nwps_gauges.output_file})
- `fetch_study_scope`: study-scope
- `transform_point_extract`: transform.point_extract -> `series<static,stations>[discharge]`  (inputs: path={steps.spatial_interpolation.output_file}, points={steps.fetch_study_scope.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 42. Goal `teleconnection.lagged_correlation` (variables: discharge)
- `fetch_study_scope`: study-scope
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `teleconnection_lagged_correlation`: teleconnection.lagged_correlation -> `geometry<static,*>[discharge]:correlation`  (inputs: file={steps.fetch_study_scope.output_file}, index={steps.fetch_usgs_nwis_peaks.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 43. Goal `sealevel.scenarios.local`
- `fetch_noaa_coops_sea_level_trends`: noaa-coops-sea-level-trends
- `scenarios_local`: sealevel.scenarios.local -> `series<annual,point>[sea_level]:prediction`  (inputs: file={steps.fetch_noaa_coops_sea_level_trends.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 44. Goal `rs.snow.cover_fraction`
- `fetch_modis_mod10a1_pc`: modis-mod10a1-pc
- `snow_cover_fraction`: rs.snow.cover_fraction -> `grid<*,grid>[snow_cover_fraction]`  (inputs: path={steps.fetch_modis_mod10a1_pc.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 45. Goal `urban.swmm.simulate`
- `fetch_bellinge_swmm_model`: bellinge-swmm-model
- `swmm_simulate`: urban.swmm.simulate -> `table<static,stations>[flooding_volume,flooding_duration,discharge]:metrics`  (inputs: model={steps.fetch_bellinge_swmm_model.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 46. Goal `geo.terrain.curvature`
- `fetch_usgs_3dep_dem`: usgs-3dep-dem
- `terrain_curvature`: geo.terrain.curvature -> `grid<static,grid>[curvature]`  (inputs: path={steps.fetch_usgs_3dep_dem.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 47. Goal `radar.qpe.gauge_adjustment`
- `fetch_cmip6_pangeo_daily_chunked`: cmip6-pangeo-daily-chunked
- `fetch_ghcnd`: ghcnd
- `qpe_gauge_adjustment`: radar.qpe.gauge_adjustment -> `grid<daily,grid>[precipitation]:corrected`  (inputs: path={steps.fetch_cmip6_pangeo_daily_chunked.output_file}, gauges={steps.fetch_ghcnd.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 48. Goal `geo.basin.hypsometry`
- `fetch_usgs_3dep_dem`: usgs-3dep-dem
- `fetch_study_scope`: study-scope
- `basin_hypsometry`: geo.basin.hypsometry -> `table<static,stations>[elevation]:quantiles`  (inputs: path={steps.fetch_usgs_3dep_dem.output_file}, zones={steps.fetch_study_scope.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 49. Goal `balance.catchment`
- `fetch_usgs_nwis_peaks`: usgs-nwis-peaks
- `fetch_open_meteo_archive`: open-meteo-archive
- `balance_catchment`: balance.catchment -> `table<annual,basin>[precipitation,evapotranspiration,runoff]`  (inputs: precip_file={steps.fetch_usgs_nwis_peaks.output_file}, streamflow_file={steps.fetch_open_meteo_archive.output_file})

- [ ] compatible   - [ ] incompatible   - note: 

## 50. Goal `geo.reproject.vector`
- `fetch_study_scope`: study-scope
- `reproject_vector`: geo.reproject.vector -> `geometry<static,stations>[]`  (inputs: file={steps.fetch_study_scope.output_file})

- [ ] compatible   - [ ] incompatible   - note: 
