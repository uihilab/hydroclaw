# Use the PROJ/GDAL data bundled with sf/terra, not a system install's.
Sys.unsetenv(c("PROJ_LIB", "PROJ_DATA", "GDAL_DATA"))
suppressMessages({library(sf); library(terra)})
p <- inputs()
res <- if (is.null(p$resolution)) 30 else as.numeric(p$resolution)
crs <- if (is.null(p$crs)) "EPSG:5070" else p$crs
if (!is.null(p$geometry)) {
  g <- p$geometry; if (is.list(g)) g <- as.character(jsonlite::toJSON(g, auto_unbox = TRUE))
  v <- st_read(g, quiet = TRUE); if (is.na(st_crs(v))) st_crs(v) <- 4326
  area <- st_union(st_make_valid(st_transform(v, 4326)))
} else if (!is.null(p$bbox)) {
  b <- p$bbox; if (is.character(b)) b <- as.numeric(strsplit(b, ",")[[1]])
  area <- st_as_sfc(st_bbox(c(xmin = b[1], ymin = b[2], xmax = b[3], ymax = b[4]), crs = 4326))
} else fail("fetch.geo.dem needs geometry or bbox")
# Web-Mercator zoom whose ground pixel is at or finer than the requested resolution.
scale <- as.numeric(diff(st_bbox(st_transform(area, 5070))[c(1, 3)]) / diff(st_bbox(st_transform(area, 3857))[c(1, 3)]))
z <- max(1, min(14, ceiling(log2(156543.03 * scale / res))))
dem <- elevatr::get_elev_raster(st_sf(geometry = area), z = z, src = "aws", clip = "locations", verbose = FALSE)
if (!inherits(dem, "SpatRaster")) dem <- terra::rast(dem)
dem <- terra::project(dem, crs, res = res, method = "bilinear")
dem <- terra::mask(terra::crop(dem, terra::vect(st_transform(area, crs))), terra::vect(st_transform(area, crs)))
names(dem) <- "elevation"
vals <- terra::values(dem, mat = FALSE); n <- sum(is.finite(vals))
if (n == 0) fail("elevatr returned no elevation cells for the area")
path <- out("dem_elevatr.tif"); terra::writeRaster(dem, path, overwrite = TRUE)
complete(list(output_file = path, rows = n, shape = c(terra::nrow(dem), terra::ncol(dem)), resolution_m = res, crs = crs, zoom = z,
  bbox = as.numeric(st_bbox(area)), units = "m", min_m = min(vals, na.rm = TRUE), max_m = max(vals, na.rm = TRUE),
  source = "AWS Terrain Tiles via elevatr::get_elev_raster (USGS 3DEP within the US)"))
