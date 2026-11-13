# Flood-event hydrograph metrics from instantaneous discharge (UTC, m3 s-1).
# Events: local maxima separated by troughs at least delta_y below the peak (hydroEvents::eventMaxima;
# negative delta_y is a fraction of the peak), kept when the peak exceeds min_peak. Rising limb: from the
# event's preceding trough to the peak (hydroEvents::limbs). The rise starts at the last time on the rising
# limb when discharge is at most Qtrough + rise_start_fraction (Qpeak - Qtrough) (default 0.05), so flat
# baseflow before the storm is not counted. Rise time = start of rise to peak (h); rate of rise =
# (Qpeak - Qstart) / rise time (m3 s-1 h-1); unit peak discharge = Qpeak / area (m3 s-1 km-2);
# Saharia et al. (2017) flashiness = rate of rise / area. With rainfall, the lag time is the time from the
# centroid of the rainfall in the rain_window_hours before the peak (interval mid-times) to the peak.
# Inputs: file (date, discharge), precipitation (optional; date, precipitation), site (optional; drainage_area).
# Params: delta_y, min_peak, drainage_area_km2, rain_window_hours, rise_start_fraction.
p <- inputs()
if (is.null(p$file)) fail("input 'file' (instantaneous discharge) is missing")
d <- read.csv(p$file, check.names = FALSE)
if (!all(c("date", "discharge") %in% names(d))) fail(sprintf("the discharge file needs date and discharge columns (columns: %s)", paste(names(d), collapse = ", ")))
d$t <- as.POSIXct(sub("Z$", "", d$date), format = "%Y-%m-%dT%H:%M:%S", tz = "UTC")
d <- d[!is.na(d$t) & is.finite(d$discharge), ]
d <- d[order(d$t), ]
if (nrow(d) < 10) fail("fewer than 10 valid discharge values")
q <- d$discharge; tt <- d$t
step <- stats::median(as.numeric(diff(tt), units = "mins"))
dy <- if (is.null(p$delta_y)) -0.5 else as.numeric(p$delta_y)
ev <- hydroEvents::eventMaxima(q, delta.y = dy, delta.x = 1, threshold = -1, out.style = "summary")
if (is.null(ev) || !nrow(ev)) fail("no events found; lower delta_y")
lb <- hydroEvents::limbs(data = q, dates = NULL, events = ev, to.plot = FALSE)
area <- p$drainage_area_km2
if (is.null(area) && !is.null(p$site)) {
  s <- read.csv(p$site, check.names = FALSE)
  col <- grep("^drainage_area", names(s), value = TRUE)[1]
  if (!is.na(col)) area <- as.numeric(s[[col]][1])
}
area <- if (is.null(area)) NA_real_ else as.numeric(area)
rain <- NULL
if (!is.null(p$precipitation)) {
  r <- read.csv(p$precipitation, check.names = FALSE)
  pc <- if ("precipitation" %in% names(r)) "precipitation" else grep("^precipitation", names(r), value = TRUE)[1]
  # rainfall times may come with or without seconds (domain means are written as YYYY-MM-DDTHH:MM)
  r$t <- as.POSIXct(sub("Z$", "", r$date), format = "%Y-%m-%dT%H:%M:%S", tz = "UTC")
  r$t[is.na(r$t)] <- as.POSIXct(sub("Z$", "", r$date[is.na(r$t)]), format = "%Y-%m-%dT%H:%M", tz = "UTC")
  r <- r[!is.na(r$t) & is.finite(r[[pc]]), ]
  rstep <- stats::median(as.numeric(diff(sort(unique(r$t))), units = "secs"))
  rain <- data.frame(mid = r$t - rstep / 2, p = r[[pc]])
}
win <- if (is.null(p$rain_window_hours)) 24 else as.numeric(p$rain_window_hours)
minpk <- if (is.null(p$min_peak)) -Inf else as.numeric(p$min_peak)
fr <- if (is.null(p$rise_start_fraction)) 0.05 else as.numeric(p$rise_start_fraction)
rows <- list()
for (k in seq_len(nrow(lb))) {
  i0 <- lb$ris.srt[k]; ip <- lb$ris.end[k]; i1 <- lb$fal.end[k]
  if (q[ip] <= minpk || ip <= i0) next
  low <- which(q[i0:ip] <= q[i0] + fr * (q[ip] - q[i0]))
  is <- i0 + max(low) - 1
  rise_h <- as.numeric(difftime(tt[ip], tt[is], units = "hours"))
  gaps <- as.numeric(diff(tt[is:ip]), units = "mins")
  after <- if (ip < length(tt)) as.numeric(difftime(tt[ip + 1], tt[ip], units = "mins")) else NA_real_
  rate <- (q[ip] - q[is]) / rise_h
  lag <- NA_real_; rain_mm <- NA_real_
  if (!is.null(rain)) {
    w <- rain[rain$mid > tt[ip] - win * 3600 & rain$mid <= tt[ip], ]
    if (nrow(w) && sum(w$p) > 0) {
      cen <- sum(as.numeric(w$mid) * w$p) / sum(w$p)
      lag <- (as.numeric(tt[ip]) - cen) / 3600; rain_mm <- sum(w$p)
    }
  }
  rows[[length(rows) + 1]] <- data.frame(
    date = format(tt[i0], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"), rise_start = format(tt[is], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"), peak_time = format(tt[ip], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
    end = format(tt[i1], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"), discharge = q[ip], discharge_at_trough = q[i0], discharge_at_rise_start = q[is],
    trough_to_peak_hours = round(as.numeric(difftime(tt[ip], tt[i0], units = "hours")), 3),
    hydrograph_rise_time = round(rise_h, 3), discharge_rise_rate = round(rate, 3),
    unit_discharge = if (is.finite(area)) round(q[ip] / area, 4) else NA_real_,
    flashiness_saharia = if (is.finite(area)) round(rate / area, 5) else NA_real_,
    lag_time = round(lag, 3), event_rainfall_mm = rain_mm,
    gap_on_rising_limb = length(gaps) > 0 && max(gaps) > 3 * step, gap_after_peak = is.finite(after) && after > 3 * step)
}
if (!length(rows)) fail("no event peaks exceed min_peak")
res <- do.call(rbind, rows)
path <- out("flood_event_metrics.csv"); write.csv(res, path, row.names = FALSE)
big <- res[which.max(res$discharge), ]
complete(list(output_file = path, events = nrow(res), sampling_minutes = step, drainage_area_km2 = area,
  delta_y = dy, rise_start_fraction = fr, min_peak = if (is.finite(minpk)) minpk else NULL, rain_window_hours = win, rainfall = !is.null(rain),
  largest_peak = big$discharge, largest_peak_time = big$peak_time, largest_rise_time_h = big$hydrograph_rise_time,
  largest_rise_rate = big$discharge_rise_rate, largest_unit_discharge = big$unit_discharge, largest_lag_time_h = big$lag_time,
  events_with_gaps = sum(res$gap_on_rising_limb | res$gap_after_peak), functions = "hydroEvents::eventMaxima, hydroEvents::limbs"))

