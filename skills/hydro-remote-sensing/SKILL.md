---
name: hydro-remote-sensing
description: Use for satellite imagery and derived rasters: STAC search and loading, cloud masking, spectral indices, surface-water and snow mapping, gap filling and composites, land-cover summaries and change, and DEM terrain attributes (slope, curvature, TWI, HAND, stream order, hypsometry).
---

# Remote Sensing and Terrain

## Tools
- Imagery: `fetch.geo.stac` (search and load in one step) or `stac.search` → `stac.load` (params `catalog`, `collection`, `bbox`, `datetime`, `query`, `assets`, `resolution`, `crs`). Datasets: `landsat-c2-l2`, `sentinel-2-l2a`, `modis-mod13q1-ndvi`, `jrc-global-surface-water`, `esa-worldcover`, `copernicus-dem-glo30`. NASA granules: `fetch.geo.earthdata` (`modis-mod10a1-snow`; needs an Earthdata login already on the machine).
- Land cover: `fetch.geo.landcover` (`nlcd-landcover`, `year`) → `geo.landcover.summary` (`groups`) or `geo.landcover.change` (two dates).
- Preprocessing: `rs.cloud_mask` (`mask`, `dilate_px`) → `rs.composite` (`period`, `stat`) or `rs.gapfill.cloud` (`max_gap_days`, optional second sensor).
- Indices: `rs.index.ndvi`, `rs.index.ndwi`, `rs.index.mndwi`, `rs.index.ndsi`, `rs.index.spectral` (`index`, any Awesome Spectral Indices name).
- Products: `rs.water.extent` (`threshold`), `rs.snow.cover_fraction` (`ndsi_threshold`).
- Terrain, after the DEM and flow steps in hydro-spatial (`fetch.geo.dem` or `copernicus-dem-glo30`, `geo.dem.condition`, `geo.flow.direction`, `geo.flow.accumulation`, `geo.streams.extract`): `geo.terrain.slope` (`units`), `geo.terrain.curvature` (`kind`), `geo.terrain.twi`, `geo.terrain.hand`, `geo.streams.order`, `geo.basin.hypsometry`, `geo.basin.morphometry`.
- Basin values: `geo.zonal_stats` or `transform.domain_mean` (hydro-spatial); maps with `figure.map`.
- Sequence: `find_tools "NDVI"` (or "surface water", "snow cover", "wetness index") → `plan_study` with `goal {capability: ...}` and `forEach` over basins or dates → `run_plan`. No validated compute skill covers this domain yet; methods run through `hydro run_method` with the `method_id`.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| STAC search and load (`geo.fetch.stac_odc`, `geo.stac.search_pystac`, `geo.stac.load_odc`) | Planetary Computer collections; signed URLs, one grid and CRS | STAC, PlanetaryComputer |
| Earthdata download (`geo.fetch.earthaccess`) | NASA products not on STAC (MOD10A1) | earthaccess |
| Landsat QA mask (`geo.cloud.landsat_qa`) | Landsat Collection 2 (CFMask bits) | ZhuWoodcock2012, Crawford2023 |
| Sentinel-2 SCL mask (`geo.cloud.s2_scl`) | Sentinel-2 L2A (Sen2Cor classes) | MainKnorn2017 |
| NDVI (`geo.index.ndvi`) | Vegetation greenness | Rouse1974, Tucker1979 |
| NDWI (`geo.index.ndwi`) or MNDWI (`geo.index.mndwi`) | Open water; MNDWI near built-up areas | McFeeters1996, Xu2006 |
| AWEI (`geo.index.awei`); any index (`geo.index.asi`) | Water with shadows (AWEIsh); EVI, SAVI, NBR and others | Feyisa2014, Montero2023 |
| NDSI (`geo.index.ndsi`) | Snow | Hall1995 |
| Water threshold, fixed (`geo.water.fixed_threshold`) or Otsu (`geo.water.otsu`) | 0 for NDWI and MNDWI; Otsu per scene when the histogram is bimodal | McFeeters1996, Xu2006, Otsu1979, Donchyts2016 |
| Fractional snow (`geo.fsc.salomonson_appel`) or binary (`geo.fsc.binary_ndsi`) | FSC from NDSI; snow or no snow at NDSI 0.4 | SalomonsonAppel2004, Hall1995, HallRiggs2007 |
| Temporal gap fill (`geo.gapfill.temporal`) | Daily MODIS snow: Terra and Aqua, then adjacent days | Parajka2008, Gafurov2009 |
| Median (`geo.composite.median`) or maximum value (`geo.composite.max_value`) | Reflectance composites; NDVI composites that suppress residual cloud | Holben1986 |
| Land-cover fractions (`geo.lc.fraction_exact`, `geo.lc.cover_statistics`) | Partial cells at basin edges; NLCD class and category shares | Homer2020, Chegini2021 |
| Transition matrix (`geo.lcc.transition_matrix`) | Gains, losses and persistence between two co-registered maps | Pontius2004 |
| Slope and aspect (`geo.slope.horn`); curvature (`geo.curvature.zevenbergen_thorne`) | Standard 3 × 3 terrain derivatives | Horn1981, ZevenbergenThorne1987 |
| TWI (`geo.twi.beven_kirkby`) with MFD accumulation (`geo.facc.mfd`) | Saturation-prone areas | BevenKirkby1979, Sorensen2006, Freeman1991, Quinn1991 |
| HAND (`geo.hand.flowpath`) | Floodplain and relative-elevation mapping | Renno2008, Nobre2011 |
| Stream order (`geo.order.strahler`, `geo.order.shreve`); hypsometry (`geo.hypsometry.strahler`) | Network hierarchy; basin relief distribution | Strahler1957, Shreve1966, Strahler1952 |

No tool yet: DSWE decision rules (`geo.water.dswe`), spatial and snow-line gap filling (`geo.gapfill.spatial_snowline`), geomedian composites (`geo.composite.geomedian`, Roberts2017), and Horton–Strahler morphometry (`geo.morph.horton_strahler`), so `geo.basin.morphometry` cannot run. Follow step 4 of CLAUDE.md.

## Data and checks
- Apply reflectance scale and offset before any index: Landsat Collection 2 Level-2 is DN × 0.0000275 − 0.2; Sentinel-2 L2A from processing baseline 04.00 carries a −1000 offset. Check the item metadata.
- Mask clouds before indices and composites; count clear observations per pixel and report them.
- Bands differ in resolution (Sentinel-2 SWIR at 20 m, visible and NIR at 10 m); `stac.load` puts them on one grid, so state the resolution chosen.
- MOD10A1 holds NDSI snow cover from 0 to 100 with flag codes above 100; scale to 0–1 and mask flags before `rs.snow.cover_fraction`.
- Compute areas in an equal-area CRS; resample categorical rasters (land cover, masks) with nearest neighbour only.
- Terrain: TWI needs a minimum slope to avoid division by zero; HAND needs the stream threshold used by `geo.streams.extract`.

## Reporting
- Collection, dates, cloud filter, mask flags, scale and offset, grid and CRS, and clear-pixel counts.
- Index formula and bands; water or snow threshold and how it was chosen; composite period and statistic.
- Land cover: product and year, class grouping, fractions per polygon; transition matrix with gross and net change.
- Terrain: DEM product and resolution, conditioning, flow algorithm, stream threshold.

## Pitfalls
- NDSI and MNDWI use the same bands; water bodies look like snow. Mask water before snow mapping.
- Landsat 7 images after May 2003 have scan-line gaps (SLC-off); composite or exclude them.
- ESA WorldCover 2020 and 2021 come from different algorithm versions; differences between them are not land-cover change.
- `copernicus-dem-glo30` is a surface model including canopy and buildings; HAND and TWI on it are biased in forests and cities. Prefer `usgs-3dep-dem` in the United States.
- Mixing sensors (Landsat 5/7 with 8/9, Landsat with Sentinel-2) shifts index values; check consistency on overlapping dates before trend work.
- A fixed water threshold fails over turbid water, shadows and snow; inspect the mask on a map (`figure.map`).
