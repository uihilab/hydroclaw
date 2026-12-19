# Rainfall-runoff events (hydroEvents; Wasko and Guo 2022): Lyne-Hollick baseflow
# (hydroEvents::baseflowB, alpha bf_alpha), flow events where quickflow dominates
# (hydroEvents::eventBaseflow, BFI threshold 0.5), each paired with the rainfall from
# pairing_window_days before its start to its end. Quickflow depth is the event's flow above
# baseflow over the drainage area; the runoff coefficient is quickflow depth over event rainfall.
# Inputs: file (daily flow: date + flow in cfs, or m3/s when the column ends in _cms or _m3s),
# precipitation (daily: date + mm); params drainage_area_km2, bf_alpha, min_quickflow (mm), pairing_window_days.
p <- inputs()
rd <- function(key, pat) {
  if (is.null(p[[key]])) fail(sprintf("input '%s' is missing", key))
  d <- read.csv(p[[key]], check.names = FALSE)
  dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time")][1]
  if (is.na(dc)) fail(sprintf("input '%s' has no date column", key))
  vc <- if (!is.null(p[[paste0(key, "_column")]])) p[[paste0(key, "_column")]] else {
    num <- value_columns(setdiff(names(d)[vapply(d, is.numeric, logical(1))], dc), d)
    hit <- grep(pat, num, value = TRUE)
    if (length(hit) >= 1) hit[1] else if (length(num) == 1) num else
      fail(sprintf("input '%s' has %d numeric columns (%s); give %s_column", key, length(num), paste(num, collapse = ", "), key)) }
  data.frame(date = as.Date(substr(as.character(d[[dc]]), 1, 10)), v = suppressWarnings(as.numeric(d[[vc]])), col = vc)
}
q <- rd("file", "flow|discharge|_cfs|_cms"); P <- rd("precipitation", "precip|rain")
area <- if (is.null(p$drainage_area_km2)) fail("give drainage_area_km2") else as.numeric(p$drainage_area_km2)
alpha <- if (is.null(p$bf_alpha)) 0.925 else as.numeric(p$bf_alpha)
win <- if (is.null(p$pairing_window_days)) 3 else as.integer(p$pairing_window_days)
m <- merge(q[, 1:2], P[, 1:2], by = "date"); m <- m[order(m$date), ]; names(m) <- c("date", "q", "p")
gaps <- sum(is.na(m$q)); if (gaps) m$q <- stats::approx(seq_along(m$q), m$q, seq_along(m$q), rule = 2)$y
m$p[is.na(m$p)] <- 0
if (nrow(m) < 365) fail(sprintf("flow and precipitation share only %d days", nrow(m)))
to_m3s <- if (grepl("_cms$|_m3s$|m3_s", q$col[1])) 1 else 0.0283168466
bfo <- hydroEvents::baseflowB(m$q, alpha = alpha)
bf <- as.numeric(bfo$bf); bfi <- as.numeric(bfo$bfi)
ev <- hydroEvents::eventBaseflow(m$q, BFI_Th = 0.5, bfi = bfi)
if (!NROW(ev)) fail("hydroEvents found no quickflow events")
rows <- lapply(seq_len(nrow(ev)), function(i) {
  k <- ev$srt[i]:ev$end[i]; kp <- max(1, ev$srt[i] - win):ev$end[i]
  qf_mm <- sum(pmax(m$q[k] - bf[k], 0)) * to_m3s * 86400 / (area * 1e6) * 1000
  rain <- sum(m$p[kp]); j <- k[which.max(m$q[k])]
  data.frame(date = m$date[ev$srt[i]], end_date = m$date[ev$end[i]], rain_mm = rain, quickflow_mm = qf_mm,
             peak = m$q[j], peak_date = m$date[j], runoff_coefficient = if (rain > 0) qf_mm / rain else NA_real_)
})
tab <- do.call(rbind, rows)
if (!is.null(p$min_quickflow)) tab <- tab[tab$quickflow_mm >= as.numeric(p$min_quickflow), ]
names(tab)[names(tab) == "peak"] <- if (to_m3s == 1) "peak_cms" else "peak_cfs"
path <- out("rainfall_runoff_events.csv"); write.csv(tab, path, row.names = FALSE)
complete(list(output_file = path, events = nrow(tab), events_with_rain = sum(tab$rain_mm > 0),
  median_runoff_coefficient = stats::median(tab$runoff_coefficient, na.rm = TRUE),
  baseflow_index = sum(bf) / sum(m$q), bf_alpha = alpha, pairing_window_days = win, drainage_area_km2 = area,
  flow_days_interpolated = gaps, days = nrow(m)))
