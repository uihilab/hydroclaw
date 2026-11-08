suppressMessages(library(dataRetrieval))
p <- inputs()
site <- as.character(if (!is.null(p$site)) p$site else p$sites)[1]
if (is.na(site) || !nzchar(site)) fail("site (USGS site number) is required")
if (!grepl("^USGS-", site, ignore.case = TRUE)) site <- paste0("USGS-", site)
start <- if (!is.null(p$start)) as.character(p$start) else "1800-01-01"
end <- if (!is.null(p$end)) as.character(p$end) else format(Sys.Date())
d <- read_waterdata_field_measurements(monitoring_location_id = site, parameter_code = c("00060", "00065"), time = c(start, end))
if (is.null(d) || nrow(d) == 0) fail(sprintf("No field measurements for %s between %s and %s", site, start, end))
d <- as.data.frame(sf::st_drop_geometry(d))
tod <- ifelse(is.na(d$time_of_day) | d$time_of_day == "", "00:00:00", substr(d$time_of_day, 1, 8))
d$datetime <- as.POSIXct(paste(format(as.Date(d$time)), tod), tz = "UTC")
q <- d[d$parameter_code == "00060", ]
gh <- d[d$parameter_code == "00065", ]
if (nrow(q) == 0) fail(sprintf("No discharge measurements for %s between %s and %s", site, start, end))
bad <- setdiff(unique(q$unit_of_measure), "ft^3/s")
if (length(bad)) fail(paste("Unexpected discharge unit", paste(bad, collapse = ",")))
# Gage height of the visit: the mean gage height reading, else the mean of the visit's readings
gh_visit <- sapply(q$field_visit_id, function(v) {
  g <- gh[gh$field_visit_id == v & gh$unit_of_measure == "ft", ]
  m <- g[tolower(g$reading_type) == "meangageheight", ]
  if (nrow(m)) mean(m$value) else if (nrow(g)) mean(g$value) else NA_real_
})
res <- data.frame(date = format(q$datetime, "%Y-%m-%dT%H:%M:%SZ"), site = site, field_visit_id = q$field_visit_id,
  discharge_m3s = q$value * 0.028316846592, gage_height_m = gh_visit * 0.3048, discharge_cfs = q$value, gage_height_ft = gh_visit,
  measurement_rated = q$measurement_rated, observing_procedure = q$observing_procedure, control_condition = q$control_condition,
  approval_status = q$approval_status, qualifier = q$qualifier, measuring_agency = q$measuring_agency)
res <- res[order(q$datetime), ]
path <- out("field_measurements.csv"); write.csv(res, path, row.names = FALSE)
r <- table(ifelse(is.na(res$measurement_rated), "unrated", res$measurement_rated))
complete(list(output_file = path, site = site, rows = nrow(res), paired_with_gage_height = sum(!is.na(res$gage_height_m)),
  start = res$date[1], end = res$date[nrow(res)], requested_start = start, requested_end = end, time_zone = "UTC",
  units = list(discharge_m3s = "m3/s", gage_height_m = "m", discharge_cfs = "ft3/s", gage_height_ft = "ft"),
  ratings = as.list(setNames(as.integer(r), names(r))),
  source = "USGS Water Data API field-measurements (dataRetrieval::read_waterdata_field_measurements)"))
