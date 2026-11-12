---
name: hydro-geospatial
description: Geospatial: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: geospatial
---

# Geospatial

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Elevation, land cover, hydrography and imagery sources
- `fetch.geo.dem`: Digital elevation model for an area (USGS 3DEP)
- `fetch.geo.landcover`: National Land Cover Database land cover for an area
- `fetch.geo.hydrography`: Hydrography vectors: NHDPlus HR flowlines and catchments, WBD hydrologic units
- `fetch.geo.stac`: Search a STAC catalogue and load matching assets as a datacube (Planetary Computer by default)
- `fetch.geo.earthdata`: NASA Earthdata granules by short name (CMR search and download)

### STAC catalogue search and loading
- `stac.search`: STAC item search (collection, area, time, property filters)
- `stac.load`: Load STAC items into an xarray datacube on a common grid

### DEM conditioning and flow routing
- Terrain: report DEM product and resolution, conditioning, flow algorithm and stream threshold.

- `geo.dem.condition`: Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution)
- `geo.flow.direction`: Flow direction grid from a conditioned DEM
- `geo.flow.accumulation`: Flow accumulation (upslope cells or specific contributing area)
- `geo.streams.extract`: Stream network from a flow-accumulation threshold (raster and vector)
- `geo.streams.order`: Stream order of a raster stream network

### Terrain attributes (HAND, slope, curvature, wetness index)
- `geo.terrain.hand`: Height above nearest drainage (HAND)
- `geo.terrain.slope`: Slope and aspect from a DEM
- `geo.terrain.curvature`: Terrain curvature (total, profile and plan)
- `geo.terrain.twi`: Topographic wetness index

### DEM-based watersheds, hypsometry and morphometry
- `geo.basin.delineate.dem`: Watershed polygons upstream of pour points from a flow-direction grid
- `geo.basin.hypsometry`: Hypsometric curve and integral of areas
- `geo.basin.morphometry`: Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios

### Land-cover summaries and change
- `geo.landcover.summary`: Land-cover class fractions within polygons
- `geo.landcover.change`: Land-cover transition matrix between two dates

### Spectral indices from surface reflectance
- `rs.index.ndvi`: Normalized difference vegetation index
- `rs.index.ndwi`: Normalized difference water index (McFeeters)
- `rs.index.mndwi`: Modified normalized difference water index (Xu)
- `rs.index.ndsi`: Normalized difference snow index
- `rs.index.spectral`: Any named spectral index (EVI, SAVI, NBR, AWEI, ...)

### Cloud masking, surface-water extent, snow-cover fraction, gap filling, compositing
- Report for every image product: collection, dates, cloud filter, mask flags, scale and offset, grid resolution and CRS, clear observations per pixel, and the index formula and bands.
- Mixing sensors (Landsat 5/7 with 8/9, Landsat with Sentinel-2) shifts index values; check consistency on overlapping dates before trend work.

- `rs.cloud_mask`: Mask clouds, cloud shadow, snow and fill from quality bands
- `rs.water.extent`: Surface-water mask from a water index
- `rs.snow.cover_fraction`: Fractional snow-covered area from NDSI
- `rs.gapfill.cloud`: Fill cloud gaps in a daily raster series (temporal and combined-sensor filters)
- `rs.composite`: Temporal composite of a raster time series (median, maximum value, mean, geometric median)

### Reprojection, mosaicking and clipping
- `geo.reproject.raster`: Reproject (warp) a raster to another coordinate reference system
- `geo.reproject.vector`: Reproject vector geometries to another coordinate reference system
- `geo.raster.mosaic_clip`: Mosaic raster tiles and clip to a polygon
