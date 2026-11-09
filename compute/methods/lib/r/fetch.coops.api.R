suppressPackageStartupMessages(library(VulnToolkit))
p <- inputs()
product <- if (is.null(p$product)) "hourly_height" else p$product
datum <- if (is.null(p$datum)) "MSL" else p$datum
units <- if (is.null(p$units)) "metric" else p$units
if (units != "metric") fail(paste0("This script requests metric units (m); got units=", units))
intervals <- c(water_level="6 minute", hourly_height="hourly", high_low="HL", monthly_mean="monthly")
if (!product %in% names(intervals)) fail(paste0("VulnToolkit::noaa serves verified water levels only (water_level, hourly_height, high_low, monthly_mean); product '", product, "' is not available through it"))
start <- as.Date(p$start); end <- as.Date(p$end)
d <- VulnToolkit::noaa(begindate=format(start, "%Y%m%d"), enddate=format(end, "%Y%m%d"), station=as.character(p$station),
                       units="meters", datum=datum, interval=intervals[[product]], time="GMT", continuous=FALSE)
if (is.null(d) || nrow(d) == 0) fail(paste0("No NOAA CO-OPS data returned for station ", p$station, " and the requested period"))
if (product == "monthly_mean") {
  date <- as.POSIXct(sprintf("%04d-%02d-01", as.integer(d$Year), as.integer(d$Month)), tz="UTC")
  value <- suppressWarnings(as.numeric(d$MSL))
} else {
  date <- as.POSIXct(d[[1]], tz="UTC"); value <- suppressWarnings(as.numeric(d[[2]]))
}
keep <- !is.na(date) & date >= as.POSIXct(start, tz="UTC") & date < as.POSIXct(end + 1, tz="UTC")
result <- data.frame(date=format(date[keep], "%Y-%m-%d %H:%M:%S"), water_level_m=value[keep])
if (product == "high_low") result$tide <- as.character(d$tide[keep])
result <- result[!duplicated(result$date), ]
if (nrow(result) == 0) fail("No NOAA CO-OPS data inside the requested period")
path <- out("water_level_m.csv"); write.csv(result, path, row.names=FALSE)
complete(list(output_file=path, station=as.character(p$station), product=product, datum=datum, time_zone="UTC", units="m", rows=nrow(result),
              start=result$date[1], end=result$date[nrow(result)], requested_start=p$start, requested_end=p$end,
              missing_values=sum(is.na(result$water_level_m)), source="NOAA CO-OPS Data API via VulnToolkit::noaa"))
