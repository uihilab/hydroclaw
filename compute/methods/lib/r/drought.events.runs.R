# Drought events by run theory (Yevjevich 1967) on any series, with pooling as in Tallaksen et al.
# (1997): a step is in drought when the value is at or below the threshold (a fixed level, or the
# threshold_quantile non-exceedance quantile of the series); with pooling 'inter_event', events
# separated by at most inter_event_time steps are merged (the gap adds duration, not deficit); with
# 'moving_average', the run theory is applied to the inter_event_time-step trailing mean. Events
# shorter than min_duration steps are dropped. Severity is the summed deficit below the threshold.
# Missing values end a run. Input: file (date + value; value_col or the one numeric column).
p <- inputs()
if (is.null(p$file)) fail("input 'file' is missing")
d <- read.csv(p$file, check.names = FALSE)
dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time")][1]
if (is.na(dc)) fail("input 'file' has no date column")
vc <- if (!is.null(p$value_col)) p$value_col else if (!is.null(p$file_column)) p$file_column else {
  num <- value_columns(setdiff(names(d)[vapply(d, is.numeric, logical(1))], dc), d)
  if (length(num) != 1) fail(sprintf("input 'file' has %d numeric columns (%s); give value_col", length(num), paste(num, collapse = ", ")))
  num }
if (!vc %in% names(d)) fail(sprintf("input 'file' has no column '%s'", vc))
dates <- as.Date(substr(as.character(d[[dc]]), 1, 10)); o <- order(dates); dates <- dates[o]
x <- suppressWarnings(as.numeric(d[[vc]]))[o]
n_ <- function(v, def) if (is.null(v)) def else as.numeric(v)
pool <- if (is.null(p$pooling)) "none" else p$pooling
iet <- n_(p$inter_event_time, 0); mind <- n_(p$min_duration, 1)
thr <- if (!is.null(p$threshold)) as.numeric(p$threshold) else if (!is.null(p$threshold_quantile))
  as.numeric(stats::quantile(x, as.numeric(p$threshold_quantile), na.rm = TRUE)) else fail("give threshold or threshold_quantile")
xs <- x
if (pool == "moving_average") {
  if (iet < 2) fail("moving_average pooling needs inter_event_time of at least 2 steps")
  xs <- as.numeric(stats::filter(x, rep(1 / iet, iet), sides = 1))
}
below <- !is.na(xs) & xs <= thr
r <- rle(below); e <- cumsum(r$lengths); s <- e - r$lengths + 1
ev <- data.frame(s = s[r$values], e = e[r$values], k = rep(1, sum(r$values)))
if (pool == "inter_event" && nrow(ev) > 1 && iet > 0) {
  m <- ev[1, ]
  for (i in 2:nrow(ev)) {
    last <- m$e[nrow(m)]; gap <- ev$s[i] - last - 1
    if (gap <= iet && all(!is.na(x[(last + 1):(ev$s[i] - 1)]))) { m$e[nrow(m)] <- ev$e[i]; m$k[nrow(m)] <- m$k[nrow(m)] + 1 } else m <- rbind(m, ev[i, ])
  }
  ev <- m
}
step_days <- stats::median(as.numeric(diff(dates)), na.rm = TRUE)
unit <- if (step_days >= 27 && step_days <= 32) "months" else if (step_days >= 0.9 && step_days <= 1.1) "days" else "steps"
rows <- lapply(seq_len(nrow(ev)), function(i) {
  k <- ev$s[i]:ev$e[i]; def <- pmax(thr - xs[k], 0); def[is.na(def)] <- 0
  j <- k[which.min(xs[k])]
  data.frame(onset = dates[ev$s[i]], end = dates[ev$e[i]], duration = length(k), severity = sum(def),
             intensity = sum(def) / length(k), peak = xs[j], peak_date = dates[j], pooled_runs = ev$k[i])
})
tab <- if (length(rows)) do.call(rbind, rows) else data.frame(onset = as.Date(character()), end = as.Date(character()), duration = numeric(),
  severity = numeric(), intensity = numeric(), peak = numeric(), peak_date = as.Date(character()), pooled_runs = numeric())
dropped <- sum(tab$duration < mind); tab <- tab[tab$duration >= mind, ]
tab <- cbind(event = seq_len(nrow(tab)), tab)
path <- out("drought_events.csv"); write.csv(tab, path, row.names = FALSE)
complete(list(output_file = path, events = nrow(tab), threshold = thr, column = vc, duration_unit = unit, pooling = pool,
  inter_event_time = iet, min_duration = mind, dropped_short = dropped,
  mean_duration = if (nrow(tab)) mean(tab$duration) else NA, max_duration = if (nrow(tab)) max(tab$duration) else NA,
  max_severity = if (nrow(tab)) max(tab$severity) else NA,
  longest_onset = if (nrow(tab)) as.character(tab$onset[which.max(tab$duration)]) else NA))
