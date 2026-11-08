# Use the PROJ/GDAL data bundled with sf/terra, not a system install's.
Sys.unsetenv(c("PROJ_LIB", "PROJ_DATA", "GDAL_DATA"))
suppressMessages({library(sf); library(terra)})
p <- inputs()
catalog <- if (is.null(p$catalog)) "https://planetarycomputer.microsoft.com/api/stac/v1" else p$catalog
if (is.null(p$collection)) fail("fetch.geo.stac needs a collection")
if (!is.null(p$query)) fail("rsi::get_stac_data does not apply STAC property queries; use geo.fetch.stac_odc@python:odc-stac for a query")
assets <- p$assets; if (length(assets) == 1 && grepl(",", assets)) assets <- trimws(strsplit(assets, ",")[[1]])
if (!is.null(p$datetime)) { d <- strsplit(p$datetime, "/")[[1]]; start <- d[1]; end <- d[length(d)] } else { start <- p$start; end <- p$end }
if (is.null(start) || is.null(end)) fail("fetch.geo.stac needs datetime or start and end")
if (!is.null(p$geometry)) {
  g <- p$geometry; if (is.list(g)) g <- as.character(jsonlite::toJSON(g, auto_unbox = TRUE))
  v <- st_read(g, quiet = TRUE); if (is.na(st_crs(v))) st_crs(v) <- 4326
  area <- st_union(st_make_valid(st_transform(v, 4326)))
} else if (!is.null(p$bbox)) {
  b <- p$bbox; if (is.character(b)) b <- as.numeric(strsplit(b, ",")[[1]])
  area <- st_as_sfc(st_bbox(c(xmin = b[1], ymin = b[2], xmax = b[3], ymax = b[4]), crs = 4326))
} else fail("fetch.geo.stac needs bbox or geometry")
# rsi warps to the AOI's CRS; pixel size is in its units, so a resolution applies only with a projected crs.
aoi <- st_sf(geometry = if (is.null(p$crs)) area else st_transform(area, p$crs))
px <- if (!is.null(p$resolution) && !is.null(p$crs)) as.numeric(p$resolution) else NULL
dir <- file.path(dirname(out("x")), "rsi"); dir.create(dir, showWarnings = FALSE, recursive = TRUE)
# Keep the searched items to date each per-item output (rsi names them by datetime, which MODIS items lack).
seen <- NULL; keep_items <- function(x, ...) { seen <<- x; x }
files <- tryCatch(rsi::get_stac_data(aoi, start_date = start, end_date = end, pixel_x_size = px, pixel_y_size = px,
  asset_names = assets, stac_source = catalog, collection = p$collection, composite_function = NULL, item_filter_function = keep_items,
  output_filename = file.path(dir, paste0(p$collection, ".tif"))), error = function(e) fail(paste("rsi:", conditionMessage(e))))
if (!length(files)) fail(paste("No", p$collection, "items for the area between", start, "and", end))
if (length(seen$features) != length(files)) fail("rsi returned fewer files than items (some downloads failed)")
days <- as.Date(substr(vapply(seen$features, function(f) { d <- f$properties$datetime; if (is.null(d)) f$properties$start_datetime else d }, ""), 1, 10))
# One mosaic per acquisition day (several tiles can cover the area on one day).
ud <- sort(unique(days))
stack <- lapply(ud, function(d) { r <- lapply(files[days == d], rast); if (length(r) > 1) do.call(terra::merge, r) else r[[1]] })
bands <- names(stack[[1]])
# One multi-band GeoTIFF per asset, one band per day named by date.
paths <- vapply(bands, function(b) { s <- rast(lapply(stack, function(r) r[[b]])); names(s) <- as.character(ud)
  f <- out(paste0("stac_", p$collection, "_", b, ".tif")); writeRaster(s, f, overwrite = TRUE); f }, "")
complete(list(output_file = unname(paths[1]), output_files = unname(paths), dates = as.character(ud), rows = length(ud), shape = c(length(ud), nrow(stack[[1]]), ncol(stack[[1]])), variables = bands,
  items = length(files), start = as.character(min(ud)), end = as.character(max(ud)), requested_start = start, requested_end = end,
  crs = if (is.null(p$crs)) "EPSG:4326" else p$crs, bbox = as.numeric(st_bbox(area)), collection = p$collection, catalog = catalog,
  units = "source units (raw asset values, scale/offset applied by rsi)", source = paste("STAC", catalog, "via rsi::get_stac_data")))
