# WRTDS (Hirsch et al. 2010) with EGRET: builds EGRET's eList from a daily flow CSV and a sample
# CSV, fits the model and runs the method named by MODE (set per library entry):
#   loads       modelEstimation; daily and annual concentration and flux, flow-normalized
#   kalman      WRTDS-Kalman (Zhang & Hirsch 2019) daily and annual estimates
#   stationary  annual results with stationary flow normalization (tableResults)
#   generalized annual results with generalized flow normalization (runSeries)
#   pairs       change between two years, split into CQTC and QTC (runPairs)
#   groups      change between two groups of years (runGroups)
#   flux_bias   flux bias statistic of the fitted model (fluxBiasStat)
#   contours    concentration contour figure (plotContours)
#   conc_q      concentration-discharge figure (plotConcQ)
# Inputs: flow (daily discharge: date + flow column, units from a _cfs / _cms suffix or flow_units),
# file (water-quality samples: date + concentration column; censoring from a remark column holding "<", or
# conc_low/conc_high columns for interval data). Params: pa_start or year_start_month (default 10),
# pa_long (default 12), window_y / window_q / window_s (WRTDS half-windows, default 7 / 2 / 0.5), year1/year2 (pairs), group1/group2 as [first, last] (groups),
# window_side (generalized FN, default 7), min_obs (default 100), kalman_iter (default 200), seed.
MODE <- __MODE__
suppressPackageStartupMessages(library(EGRET))
p <- inputs()
num <- function(x, d) if (is.null(x)) d else as.numeric(unlist(x))
pa_start <- num(p$pa_start, num(p$year_start_month, 10)); pa_long <- num(p$pa_long, 12)

read_dated <- function(key) {
  if (is.null(p[[key]])) fail(sprintf("input '%s' is missing", key))
  d <- read.csv(p[[key]], check.names = FALSE, stringsAsFactors = FALSE)
  dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time", "activitystartdate")][1]
  if (is.na(dc)) fail(sprintf("input '%s' has no date column", key))
  d$.date <- as.Date(substr(as.character(d[[dc]]), 1, 10)); d[!is.na(d$.date), ]
}
numeric_col <- function(d, key, given) {
  if (!is.null(given)) { if (!given %in% names(d)) fail(sprintf("input '%s' has no column '%s'", key, given)); return(given) }
  n <- setdiff(names(d)[vapply(d, is.numeric, logical(1))], c(".date"))
  if (length(n) != 1) fail(sprintf("input '%s' has %d numeric columns (%s); give %s_column", key, length(n), paste(n, collapse = ", "), key))
  n
}

# Daily discharge (EGRET works in m3/s)
q <- read_dated("flow"); qc <- numeric_col(q, "flow", p$flow_column)
units <- if (!is.null(p$flow_units)) p$flow_units else if (grepl("_cfs$", qc)) "cfs" else if (grepl("_(cms|m3s|m3_s)$", qc)) "m3/s" else NA
if (is.na(units) || !units %in% c("cfs", "m3/s")) fail(sprintf("cannot tell the units of '%s'; give flow_units (cfs or m3/s)", qc))
q <- q[is.finite(q[[qc]]), ]
Daily <- populateDaily(data.frame(dateTime = q$.date, value = q[[qc]], code = ""), qConvert = if (units == "cfs") 35.314667 else 1, verbose = FALSE)

# Samples; censored values enter as intervals [0, limit]
s <- read_dated("file")
if (all(c("conc_low", "conc_high") %in% names(s))) {
  raw <- data.frame(dateTime = s$.date, ConcLow = s$conc_low, ConcHigh = s$conc_high)
  raw$Uncen <- as.integer(!is.na(raw$ConcLow) & raw$ConcLow == raw$ConcHigh)
  raw$ConcAve <- ifelse(is.na(raw$ConcLow), raw$ConcHigh / 2, (raw$ConcLow + raw$ConcHigh) / 2)
  Sample <- populateSampleColumns(raw)
} else {
  vc <- numeric_col(s, "file", p$file_column)
  rc <- names(s)[tolower(names(s)) %in% c("remark", "remark_code", "code", "qualifier")][1]
  code <- if (is.na(rc)) "" else ifelse(trimws(as.character(s[[rc]])) == "<", "<", "")
  Sample <- populateSampleColumns(compressData(data.frame(dateTime = s$.date, code = code, value = s[[vc]]), verbose = FALSE))
}
Sample <- Sample[Sample$Date >= min(Daily$Date) & Sample$Date <= max(Daily$Date), ]
if (nrow(Sample) < num(p$min_obs, 100)) fail(sprintf("%d samples fall within the flow record; WRTDS needs at least %d", nrow(Sample), num(p$min_obs, 100)))

INFO <- data.frame(station.nm = if (is.null(p$station_name)) "station" else p$station_name, shortName = if (is.null(p$station_name)) "station" else p$station_name,
                   paramShortName = if (is.null(p$parameter)) "constituent" else p$parameter, constitAbbrev = "constituent", staAbbrev = "station",
                   param.units = if (is.null(p$units)) "mg/l" else p$units, drainSqKm = num(p$drainage_area_km2, NA), paStart = pa_start, paLong = pa_long,
                   stringsAsFactors = FALSE)
eList <- mergeReport(INFO, Daily, Sample, verbose = FALSE)
fit <- function(e) modelEstimation(e, windowY = num(p$window_y, 7), windowQ = num(p$window_q, 2), windowS = num(p$window_s, 0.5),
                                   minNumObs = num(p$min_obs, 100), minNumUncen = 50, verbose = FALSE)
annual <- function(e) {
  a <- setupYears(e$Daily, paLong = pa_long, paStart = pa_start)
  a[, intersect(names(a), c("DecYear", "Q", "Conc", "FNConc", "Flux", "FNFlux", "GenConc", "GenFlux"))]
}
done <- function(frame, name, extra = list()) {
  path <- out(paste0(name, ".csv")); write.csv(frame, path, row.names = FALSE)
  complete(c(list(output_file = path, rows = nrow(frame), samples = nrow(eList$Sample),
                  sample_period = paste(range(eList$Sample$Date), collapse = " to "),
                  units = "concentration in sample units; flux in kg/day; Q in m3/s"), extra))
}
years <- function(x) { v <- num(x, NULL); if (is.null(v)) fail("give the years to compare"); v }

if (MODE == "loads") {
  eList <- fit(eList)
  d <- eList$Daily[, c("Date", "Q", "ConcDay", "FluxDay", "FNConc", "FNFlux")]
  write.csv(d, out("wrtds_daily.csv"), row.names = FALSE)
  done(annual(eList), "wrtds_annual", list(daily_file = out("wrtds_daily.csv")))
} else if (MODE == "kalman") {
  eList <- WRTDSKalman(fit(eList), niter = num(p$kalman_iter, 200), seed = num(p$seed, 376168), verbose = FALSE)
  write.csv(eList$Daily[, c("Date", "Q", "ConcDay", "FluxDay", "GenConc", "GenFlux")], out("wrtds_kalman_daily.csv"), row.names = FALSE)
  done(annual(eList), "wrtds_kalman_annual", list(daily_file = out("wrtds_kalman_daily.csv")))
} else if (MODE == "stationary") {
  eList <- fit(eList); done(tableResults(eList, qUnit = 2, fluxUnit = 3), "wrtds_table_stationary")
} else if (MODE == "generalized") {
  eList <- runSeries(eList, windowSide = num(p$window_side, 7), verbose = FALSE)
  done(tableResults(eList, qUnit = 2, fluxUnit = 3), "wrtds_table_generalized", list(window_side = num(p$window_side, 7)))
} else if (MODE == "pairs") {
  # Without year1/year2: the first and last water years that have a complete daily record and
  # lie within the sampled years, so the comparison spans the whole record.
  full <- as.integer(names(which(table(eList$Daily$waterYear) >= 365)))
  full <- full[full >= min(eList$Sample$waterYear) & full <= max(eList$Sample$waterYear)]
  if (is.null(p$year1) || is.null(p$year2)) {
    if (length(full) < 2) fail("give year1 and year2: fewer than two complete water years lie within the sampled years")
  }
  y <- c(if (is.null(p$year1)) min(full) else years(p$year1), if (is.null(p$year2)) max(full) else years(p$year2))
  r <- runPairs(eList, year1 = y[1], year2 = y[2], windowSide = num(p$window_side, 7), verbose = FALSE)
  done(cbind(quantity = rownames(r), as.data.frame(r)), "wrtds_pairs", list(year1 = y[1], year2 = y[2]))
} else if (MODE == "groups") {
  g1 <- years(p$group1); g2 <- years(p$group2)
  r <- runGroups(eList, group1firstYear = g1[1], group1lastYear = g1[2], group2firstYear = g2[1], group2lastYear = g2[2],
                 windowSide = num(p$window_side, 7), verbose = FALSE)
  done(cbind(quantity = rownames(r), as.data.frame(r)), "wrtds_groups")
} else if (MODE == "flux_bias") {
  eList <- fit(eList); b <- fluxBiasStat(eList$Sample)
  done(as.data.frame(b), "wrtds_flux_bias", list(flux_bias = unname(unlist(b)[3]),
       note = "flux bias statistic (Hirsch 2014); |bias| > 0.1 suggests a poorly specified model"))
} else if (MODE %in% c("contours", "conc_q")) {
  path <- out(if (MODE == "contours") "wrtds_contours.png" else "wrtds_conc_q.png")
  png(path, width = 7, height = 5, units = "in", res = 200)
  if (MODE == "contours") {
    eList <- fit(eList); yr <- range(floor(eList$Daily$DecYear))
    plotContours(eList, yearStart = yr[1], yearEnd = yr[2] + 1, qBottom = unname(quantile(eList$Daily$Q, 0.05)),
                 qTop = unname(quantile(eList$Daily$Q, 0.95)), qUnit = 2, whatSurface = 3)
  } else plotConcQ(eList, qUnit = 2)
  dev.off()
  complete(list(output_file = path, samples = nrow(eList$Sample)))
} else fail(sprintf("unknown WRTDS mode '%s'", MODE))
