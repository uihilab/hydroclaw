suppressMessages(library(dataRetrieval))
p <- inputs()
as_vec <- function(v) { if (is.null(v) || identical(v, "")) return(NULL); v <- trimws(unlist(strsplit(as.character(unlist(v)), ","))); v[nzchar(v)] }
service <- if (!is.null(p$service)) as.character(p$service) else "wqp"
sites <- as_vec(if (!is.null(p$site)) p$site else p$sites)
if (length(sites)) sites <- ifelse(grepl("-", sites), sites, paste0("USGS-", sites))
bbox <- if (!is.null(p$bbox)) as.numeric(as_vec(p$bbox)) else NULL
huc <- as_vec(p$huc); chars <- as_vec(p$characteristic); pcodes <- as_vec(p$parameter_code)
start <- if (!is.null(p$start)) as.character(p$start) else NULL
end <- if (!is.null(p$end)) as.character(p$end) else NULL
if (!length(sites) && !length(bbox) && !length(huc)) fail("wq.fetch.wqp needs a site, bbox or huc")
if (service == "wqp") {
  a <- list(service = "ResultWQX3", dataProfile = "fullPhysChem")
  if (length(sites)) a$siteid <- sites
  if (length(bbox)) a$bBox <- paste(bbox, collapse = ",")
  if (length(huc)) a$huc <- huc
  if (length(chars)) a$characteristicName <- chars
  if (length(pcodes)) a$pCode <- pcodes
  if (!is.null(start)) a$startDateLo <- start
  if (!is.null(end)) a$startDateHi <- end
  d <- do.call(readWQPdata, a); src <- "Water Quality Portal WQX 3.0 results (dataRetrieval::readWQPdata, service ResultWQX3)"
} else if (service == "usgs_samples") {
  a <- list(dataType = "results", dataProfile = "fullphyschem")
  if (length(sites)) a$monitoringLocationIdentifier <- sites
  if (length(bbox)) a$boundingBox <- bbox
  if (length(huc)) a$hydrologicUnit <- huc
  if (length(chars)) a$characteristic <- chars
  if (length(pcodes)) a$usgsPCode <- pcodes
  if (!is.null(start)) a$activityStartDateLower <- start
  if (!is.null(end)) a$activityStartDateUpper <- end
  d <- do.call(read_waterdata_samples, a); src <- "USGS Samples data service (dataRetrieval::read_waterdata_samples)"
} else fail(paste("service must be wqp or usgs_samples, got", service))
if (is.null(d) || nrow(d) == 0) fail(sprintf("No %s results for the requested place, characteristic and period", service))
col <- function(c) if (c %in% names(d)) d[[c]] else rep(NA, nrow(d))
when <- as.POSIXct(col("Activity_StartDateTime"), tz = "UTC")
date <- ifelse(is.na(when), format(as.Date(col("Activity_StartDate"))), format(when, "%Y-%m-%dT%H:%M:%SZ"))
value <- suppressWarnings(as.numeric(col("Result_Measure"))); unit <- as.character(col("Result_MeasureUnit"))
# Canonical units: concentrations in mg/L, temperature in degC; other units kept as reported
fac <- c("ug/l" = 1e-3, "µg/l" = 1e-3, "ng/l" = 1e-6, "mg/l" = 1)
conv <- function(v, u) {
  f <- unname(fac[tolower(trimws(u))]); isf <- tolower(trimws(u)) %in% c("deg f", "degf")
  list(v = ifelse(isf & !is.na(isf), (v - 32) * 5 / 9, ifelse(is.na(f), v, v * f)),
       u = ifelse(isf & !is.na(isf), "degC", ifelse(is.na(f), u, "mg/L")))
}
cv <- conv(value, unit)
dl <- conv(suppressWarnings(as.numeric(col("DetectionLimit_MeasureA"))), as.character(col("DetectionLimit_MeasureUnitA")))
res <- data.frame(date = date, site = col("Location_Identifier"), characteristic = col("Result_Characteristic"),
  characteristic_user_supplied = col("Result_CharacteristicUserSupplied"), usgs_pcode = col("USGSpcode"),
  sample_fraction = col("Result_SampleFraction"), speciation = col("Result_MethodSpeciation"),
  value = cv$v, unit = cv$u, value_reported = value, unit_reported = unit,
  detection_condition = col("Result_ResultDetectionCondition"), detection_limit = dl$v, detection_limit_unit = dl$u,
  detection_limit_type = col("DetectionLimit_TypeA"), qualifier = col("Result_MeasureQualifierCode"),
  status = col("Result_MeasureStatusIdentifier"), value_type = col("Result_MeasureType"), activity_type = col("Activity_TypeCode"),
  media = col("Activity_Media"), organization = col("Org_Identifier"),
  lat = suppressWarnings(as.numeric(col("Location_Latitude"))), lon = suppressWarnings(as.numeric(col("Location_Longitude"))))
res <- res[order(res$site, res$date), ]
path <- out("water_quality_samples.csv"); write.csv(res, path, row.names = FALSE)
dd <- sort(res$date[!is.na(res$date)]); one <- length(unique(res$site)) == 1
complete(list(output_file = path, service = service, rows = nrow(res), sites = length(unique(res$site)),
  characteristics = head(unique(na.omit(res$characteristic)), 50), start = dd[1], end = dd[length(dd)],
  requested_start = start, requested_end = end, non_detects = sum(!is.na(res$detection_condition) & res$detection_condition != ""),
  units = head(unique(na.omit(res$unit)), 20), time_zone = "UTC",
  lat = if (one) res$lat[1] else NULL, lon = if (one) res$lon[1] else NULL, source = src))
