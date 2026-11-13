suppressMessages(library(snotelr))
p <- inputs()
trip <- strsplit(as.character(p$station), ":")[[1]]
if (length(trip) < 1 || !grepl("^[0-9]+$", trip[1])) fail("station must be a SNOTEL triplet such as 663:CO:SNTL")
id <- as.integer(trip[1]); st <- if (length(trip) > 1) toupper(trip[2]) else NA; net <- if (length(trip) > 2) tolower(trip[3]) else "sntl"
el <- if (is.null(p$elements)) c("WTEQ", "PREC", "TAVG", "SNWD") else toupper(trimws(unlist(strsplit(as.character(unlist(p$elements)), ","))))
cols <- list(WTEQ = c(swe_mm = "snow_water_equivalent"), PREC = c(precipitation_cumulative_mm = "precipitation_cumulative"),
  TAVG = c(tavg_c = "temperature_mean"), TMAX = c(tmax_c = "temperature_max"), TMIN = c(tmin_c = "temperature_min"),
  SNWD = c(snow_depth_mm = "snow_depth"), PRCP = c(precipitation_increment_mm = "precipitation"))
bad <- setdiff(el, names(cols)); if (length(bad)) fail(paste("Elements not served by snotelr:", paste(bad, collapse = ","), "(use WTEQ, PREC, TAVG, TMAX, TMIN, SNWD, PRCP)"))
# snotelr requests the NRCS metric daily report (mm, cm, degC) and scales snow depth to mm
d <- snotel_download(site_id = id, network = net, metric = TRUE, internal = TRUE)
if (is.null(d) || !nrow(d)) fail(paste("No SNOTEL data for", p$station))
if (!is.na(st) && toupper(d$state[1]) != st) fail(sprintf("SNOTEL site %d is in %s, not %s: check the triplet", id, d$state[1], st))
d$date <- as.Date(d$date); d <- d[order(d$date), ]
res <- data.frame(date = d$date)
for (e in el) res[[names(cols[[e]])]] <- as.numeric(d[[cols[[e]]]])
if ("PREC" %in% el) {
  # Daily precipitation from the accumulated gauge; negative steps (resets, gauge noise) set missing
  pr <- c(NA, diff(res$precipitation_cumulative_mm)); pr[!is.na(pr) & pr < 0] <- NA
  dd <- c(NA, diff(as.numeric(res$date))); pr[!is.na(dd) & dd != 1] <- NA
  res$precipitation_mm <- round(pr, 2)
}
start <- if (!is.null(p$start)) as.Date(p$start) else min(res$date)
end <- if (!is.null(p$end)) as.Date(p$end) else max(res$date)
res <- res[res$date >= start & res$date <= end, ]
if (!nrow(res)) fail(sprintf("SNOTEL %s has no data between %s and %s (record %s to %s)", p$station, start, end, min(d$date), max(d$date)))
res$station <- sprintf("%d:%s:%s", id, d$state[1], toupper(d$network[1]))
res$date <- format(res$date)
path <- out("snotel_daily.csv"); write.csv(res, path, row.names = FALSE)
gaps <- as.integer(end - start) + 1 - nrow(res)
complete(list(output_file = path, station = res$station[1], site_name = trimws(d$site_name[1]), rows = nrow(res),
  start = res$date[1], end = res$date[nrow(res)], requested_start = format(start), requested_end = format(end), missing_days = gaps,
  lat = d$latitude[1], lon = d$longitude[1], elevation_m = d$elev[1], elements = el,
  units = list(swe_mm = "mm", precipitation_mm = "mm/day", precipitation_cumulative_mm = "mm", tavg_c = "degC", snow_depth_mm = "mm"),
  source = "NRCS SNOTEL daily report (snotelr::snotel_download)"))

