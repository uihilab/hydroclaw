# Use the PROJ/GDAL data bundled with sf/terra, not a system install's.
Sys.unsetenv(c("PROJ_LIB", "PROJ_DATA", "GDAL_DATA"))
suppressMessages({library(sf); library(terra)})
p <- inputs()
year <- if (is.null(p$year)) 2021 else as.integer(p$year)
res <- if (is.null(p$resolution)) 30 else as.numeric(p$resolution)
layer <- tolower(if (is.null(p$layer)) "cover" else p$layer)
dataset <- c(cover = "landcover", landcover = "landcover", impervious = "impervious", canopy = "canopy")[layer]
if (is.na(dataset)) fail(paste0("NLCD layer ", layer, " is not one of cover, impervious, canopy"))
if (!is.null(p$geometry)) {
  g <- p$geometry; if (is.list(g)) g <- as.character(jsonlite::toJSON(g, auto_unbox = TRUE))
  v <- st_read(g, quiet = TRUE); if (is.na(st_crs(v))) st_crs(v) <- 4326
  area <- st_union(st_make_valid(st_transform(v, 4326)))
} else if (!is.null(p$bbox)) {
  b <- p$bbox; if (is.character(b)) b <- as.numeric(strsplit(b, ",")[[1]])
  area <- st_as_sfc(st_bbox(c(xmin = b[1], ymin = b[2], xmax = b[3], ymax = b[4]), crs = 4326))
} else fail("fetch.geo.landcover needs geometry or bbox")
label <- paste0("nlcd_", layer, "_", year)
r <- FedData::get_nlcd(template = st_sf(geometry = area), label = label, year = year, dataset = unname(dataset),
  extraction.dir = file.path(dirname(out("x")), "FedData"), force.redo = TRUE)
if (!inherits(r, "SpatRaster")) r <- terra::rast(r)
if (res != 30) r <- terra::project(r, terra::crs(r), res = res, method = "near")
r <- terra::mask(r, terra::vect(st_transform(area, terra::crs(r))))
vals <- terra::values(r, mat = FALSE); ok <- !is.na(vals)
if (!any(ok)) fail(paste("NLCD returned no", layer, "cells for", year, "in the area"))
path <- out(paste0(label, ".tif")); terra::writeRaster(r, path, overwrite = TRUE, datatype = "INT1U")
info <- if (dataset == "landcover") { tb <- table(vals[ok]); list(class_counts = as.list(setNames(as.integer(tb), names(tb))), units = "NLCD class code") } else
  list(mean = mean(vals[ok]), max = max(vals[ok]), units = "percent")
complete(c(list(output_file = path, rows = sum(ok), shape = c(terra::nrow(r), terra::ncol(r)), layer = layer, year = year, resolution_m = res,
  crs = paste0("EPSG:", terra::crs(r, describe = TRUE)$code), bbox = as.numeric(st_bbox(area)), source = "MRLC NLCD via FedData::get_nlcd"), info))
