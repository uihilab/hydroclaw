suppressMessages({library(prism); library(terra)})
p <- inputs()
lst <- function(v) if (is.null(v) || identical(v, "")) character(0) else trimws(unlist(strsplit(as.character(unlist(v)), ",")))
bbox <- as.numeric(lst(p$bbox)); if (length(bbox) != 4) fail("bbox [w,s,e,n] is required")
product <- if (is.null(p$product)) "prism" else tolower(p$product)
if (product != "prism") fail(paste("product", product, "is not served by the prism implementation"))
alias <- c(precipitation = "ppt", precip = "ppt", pr = "ppt", prcp = "ppt", tavg = "tmean", tmmn = "tmin", tmmx = "tmax")
vars <- tolower(lst(p$variables)); if (!length(vars)) vars <- "ppt"
vars <- ifelse(vars %in% names(alias), alias[vars], vars)
bad <- setdiff(vars, c("ppt", "tmean", "tmin", "tmax", "tdmean", "vpdmin", "vpdmax")); if (length(bad)) fail(paste("Unknown PRISM variable(s):", paste(bad, collapse = ",")))
scale <- if (is.null(p$time_scale)) "daily" else tolower(p$time_scale)
start <- as.Date(p$start); end <- as.Date(p$end)
dl <- file.path(dirname(out("x")), "prism_archive"); dir.create(dl, showWarnings = FALSE, recursive = TRUE); prism_set_dl_dir(dl)
files <- character(0); units <- list(); first <- NULL; last <- NULL
for (v in vars) {
  if (scale == "monthly") {
    yrs <- as.integer(format(start, "%Y")):as.integer(format(end, "%Y"))
    get_prism_monthlys(v, years = yrs, mon = 1:12, keepZip = FALSE)
    a <- prism_archive_subset(v, "monthly", years = yrs, mon = 1:12, resolution = "4km")
  } else {
    get_prism_dailys(v, minDate = as.character(start), maxDate = as.character(end), keepZip = FALSE)
    a <- prism_archive_subset(v, "daily", minDate = as.character(start), maxDate = as.character(end), resolution = "4km")
  }
  if (!length(a)) fail(paste("PRISM returned no", scale, v, "grids for", start, "to", end))
  dates <- as.Date(pd_get_date(a)); keep <- dates >= as.Date(format(start, "%Y-%m-01")) & dates <= end
  a <- a[keep]; dates <- dates[keep]; o <- order(dates); a <- a[o]; dates <- dates[o]
  if (!length(a)) fail(paste("No PRISM", v, "grids inside", start, "to", end))
  r <- crop(rast(pd_to_file(a)), ext(bbox[1], bbox[3], bbox[2], bbox[4]), snap = "out")
  names(r) <- paste0(v, "_", format(dates, if (scale == "monthly") "%Y-%m" else "%Y-%m-%d")); time(r) <- dates
  if (all(is.na(values(r)))) fail(paste("PRISM", v, "cells in the bbox are all missing (PRISM covers the conterminous US)"))
  f <- out(paste0("prism_", scale, "_", v, ".tif")); writeRaster(r, f, overwrite = TRUE)
  files <- c(files, f); units[[v]] <- if (v == "ppt") paste0("mm (", scale, " total)") else if (grepl("^vpd", v)) "hPa" else "degC"
  first <- min(c(first, dates)); last <- max(c(last, dates)); shp <- dim(r)
}
unlink(dl, recursive = TRUE)
complete(list(output_file = files[1], output_files = files, product = "prism", time_scale = scale, variables = vars, units = units,
  rows = shp[3], shape = list(rows = shp[1], cols = shp[2], time = shp[3]), start = as.character(as.Date(first, origin = "1970-01-01")), end = as.character(as.Date(last, origin = "1970-01-01")),
  requested_start = as.character(start), requested_end = as.character(end), bbox = bbox, crs = "EPSG:4269 (NAD83), 4 km",
  format = "multi-band GeoTIFF, one band per time step named <var>_<date> (R env has no ncdf4 for CF NetCDF)",
  source = "PRISM Climate Group, Oregon State University, via prism::get_prism_dailys / get_prism_monthlys"))
