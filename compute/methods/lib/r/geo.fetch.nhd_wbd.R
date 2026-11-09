# Use the PROJ/GDAL data bundled with sf, not a system install's.
Sys.unsetenv(c("PROJ_LIB", "PROJ_DATA", "GDAL_DATA"))
suppressMessages({library(sf); library(nhdplusTools)})
p <- inputs()
layer <- tolower(if (is.null(p$layer)) "flowline" else p$layer)
huc <- if (is.null(p$huc)) NULL else as.character(p$huc)
hr_layers <- c(flowline = "NHDFlowline", catchment = "NHDPlusCatchment", waterbody = "NHDWaterbody")
if (!(layer %in% c(names(hr_layers), paste0("huc", c(2, 4, 6, 8, 10, 12))))) fail(paste("Unknown hydrography layer", layer))
if (!is.null(p$geometry)) {
  g <- p$geometry; if (is.list(g)) g <- as.character(jsonlite::toJSON(g, auto_unbox = TRUE))
  v <- st_read(g, quiet = TRUE); if (is.na(st_crs(v))) st_crs(v) <- 4326
  area <- st_union(st_make_valid(st_transform(v, 4326)))
} else if (!is.null(p$bbox)) {
  b <- p$bbox; if (is.character(b)) b <- as.numeric(strsplit(b, ",")[[1]])
  area <- st_as_sfc(st_bbox(c(xmin = b[1], ymin = b[2], xmax = b[3], ymax = b[4]), crs = 4326))
} else if (!is.null(huc)) {
  area <- st_union(st_make_valid(st_transform(get_huc(id = huc, type = sprintf("huc%02d", nchar(huc))), 4326)))
} else fail("fetch.geo.hydrography needs bbox, geometry or huc")
if (startsWith(layer, "huc")) {
  type <- sprintf("huc%02d", as.integer(sub("huc", "", layer)))
  res <- if (!is.null(huc) && is.null(p$bbox) && is.null(p$geometry) && nchar(huc) >= as.integer(sub("huc", "", layer)))
    get_huc(id = substr(huc, 1, as.integer(sub("huc", "", layer))), type = type) else get_huc(AOI = area, type = type)
  src <- "USGS Watershed Boundary Dataset via nhdplusTools::get_huc"
} else {
  # NHDPlus HR is served as one geodatabase per HUC4: download the HUC4s under the area, then clip.
  hu4 <- unique(get_huc(AOI = area, type = "huc04")$huc4)
  if (!length(hu4)) fail("No HUC4 found for the area")
  hr_dir <- download_nhdplushr(file.path(dirname(out("x")), "nhdplushr"), hu4)
  hr <- get_nhdplushr(hr_dir, layers = unname(hr_layers[layer]))[[1]]
  res <- st_filter(st_transform(hr, 4326), area)
  src <- "USGS NHDPlus High Resolution (HU4 geodatabases) via nhdplusTools::get_nhdplushr"
}
if (is.null(res) || nrow(res) == 0) fail(paste("No", layer, "features returned for the request"))
res <- st_transform(st_zm(res), 4326)
path <- out(paste0("nhd_", layer, ".geojson")); st_write(res, path, delete_dsn = TRUE, quiet = TRUE)
complete(list(output_file = path, rows = nrow(res), layer = layer, huc = huc, crs = "EPSG:4326", bbox = as.numeric(st_bbox(res)),
  geometry_type = unique(as.character(st_geometry_type(res))), source = src))
