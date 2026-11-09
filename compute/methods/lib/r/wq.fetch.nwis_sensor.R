suppressMessages(library(dataRetrieval))
p <- inputs()
as_vec <- function(v) { if (is.null(v) || identical(v, "")) return(character(0)); v <- trimws(unlist(strsplit(as.character(unlist(v)), ","))); v[nzchar(v)] }
sites <- as_vec(if (!is.null(p$site)) p$site else p$sites)
sites <- ifelse(grepl("^USGS-", sites, ignore.case = TRUE), sites, paste0("USGS-", sites))
pcodes <- formatC(as_vec(p$parameter_code), width = 5, flag = "0")
service <- tolower(if (!is.null(p$service)) as.character(p$service) else "continuous")
service <- switch(service, iv = , instantaneous = , uv = "continuous", dv = "daily", service)  # USGS service names
start <- p$start; end <- p$end
if (!length(sites)) fail("site is required")
if (!length(pcodes)) fail("parameter_code is required (e.g. 00010, 00095, 00300, 63680, 99133)")
if (is.null(start) || is.null(end)) fail("start and end are required")
if (service == "continuous") {
  d <- read_waterdata_continuous(monitoring_location_id = sites, parameter_code = pcodes, time = c(start, end)); fn <- "dataRetrieval::read_waterdata_continuous"
} else if (service == "daily") {
  d <- read_waterdata_daily(monitoring_location_id = sites, parameter_code = pcodes, time = c(start, end)); fn <- "dataRetrieval::read_waterdata_daily"
} else fail(paste("service must be continuous or daily, got", service))
if (is.null(d) || nrow(d) == 0) fail(sprintf("No %s values for %s parameter codes %s between %s and %s", service, paste(sites, collapse = ","), paste(pcodes, collapse = ","), start, end))
d <- as.data.frame(sf::st_drop_geometry(d))
names_map <- c("00010" = "water_temperature", "00095" = "specific_conductance", "00300" = "dissolved_oxygen", "00400" = "ph", "63680" = "turbidity",
  "99133" = "nitrate_plus_nitrite", "80154" = "suspended_sediment_concentration", "80155" = "suspended_sediment_discharge", "00060" = "discharge", "00065" = "gage_height")
stat_map <- c("00001" = "max", "00002" = "min", "00003" = "mean", "00008" = "median", "00011" = "instantaneous")
v <- as.numeric(d$value); u <- as.character(d$unit_of_measure)
# Canonical units: degC, mg/L, m3/s, m; others kept as reported (leading underscore of USGS labels dropped)
val <- v; unit <- sub("^_", "", u)
k <- u == "degF"; val[k] <- (v[k] - 32) * 5 / 9; unit[k] <- "degC"
k <- u == "mg/l"; unit[k] <- "mg/L"
k <- u == "ug/l"; val[k] <- v[k] * 1e-3; unit[k] <- "mg/L"
k <- u == "ft^3/s"; val[k] <- v[k] * 0.028316846592; unit[k] <- "m^3/s"
k <- u == "ft"; val[k] <- v[k] * 0.3048; unit[k] <- "m"
t <- if (service == "continuous") format(as.POSIXct(d$time, tz = "UTC"), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC") else format(as.Date(d$time))
st <- unname(stat_map[d$statistic_id]); st[is.na(st)] <- d$statistic_id[is.na(st)]
q <- d$qualifier; if (is.list(q)) q <- vapply(q, function(x) paste(x, collapse = ","), "")
res <- data.frame(date = t, site = d$monitoring_location_id, parameter_code = d$parameter_code, variable = unname(names_map[d$parameter_code]),
  statistic = st, value = val, unit = unit, value_reported = v, unit_reported = u, approval_status = d$approval_status,
  qualifier = q, time_series_id = d$time_series_id)
res <- res[order(res$site, res$parameter_code, res$statistic, res$date), ]
path <- out(paste0("water_quality_", service, ".csv")); write.csv(res, path, row.names = FALSE)
un <- tapply(res$unit, res$parameter_code, function(x) x[1]); ap <- table(res$approval_status)
complete(list(output_file = path, service = service, rows = nrow(res), sites = sort(unique(res$site)), parameter_codes = sort(unique(res$parameter_code)),
  parameter_codes_without_data = setdiff(pcodes, res$parameter_code), start = min(res$date), end = max(res$date),
  requested_start = start, requested_end = end, time_zone = "UTC", units = as.list(un), approval = as.list(setNames(as.integer(ap), names(ap))),
  source = paste0("USGS Water Data OGC API (", fn, ")")))
