# Exceedance of NWS flood categories by instantaneous stage (UTC, m). For each category stage (action,
# minor, moderate, major from the thresholds table, or one threshold), runs above it are found with
# hydroEvents::eventPOT, joining runs closer than min_separation_hours (min.diff in time steps). Each run
# gives first and last time above, hours above, and the peak stage and its time; the time from the first
# exceedance of the lowest category to the peak of the event is reported.
# Inputs: file (date, stage), thresholds (optional; category, stage). Params: threshold, min_separation_hours.
p <- inputs()
if (is.null(p$file)) fail("input 'file' (instantaneous stage) is missing")
d <- read.csv(p$file, check.names = FALSE)
if (!all(c("date", "stage") %in% names(d))) fail(sprintf("the stage file needs date and stage columns (columns: %s)", paste(names(d), collapse = ", ")))
d$t <- as.POSIXct(sub("Z$", "", d$date), format = "%Y-%m-%dT%H:%M:%S", tz = "UTC")
d <- d[!is.na(d$t) & is.finite(d$stage), ]; d <- d[order(d$t), ]
if (nrow(d) < 3) fail("fewer than 3 valid stage values")
step <- stats::median(as.numeric(diff(d$t), units = "mins"))
sep <- if (is.null(p$min_separation_hours)) 6 else as.numeric(p$min_separation_hours)
mindiff <- max(1, round(sep * 60 / step))
if (!is.null(p$thresholds)) {
  th <- read.csv(p$thresholds, check.names = FALSE)
  if (!all(c("category", "stage") %in% names(th))) fail("the thresholds table needs category and stage columns")
  th <- th[is.finite(th$stage), c("category", "stage")]
} else if (!is.null(p$threshold)) {
  th <- data.frame(category = "threshold", stage = as.numeric(p$threshold))
} else fail("give a thresholds table (fetch.flood.thresholds) or a threshold stage (m)")
if (!nrow(th)) fail("no category has a stage")
th <- th[order(th$stage), ]
rows <- list()
for (k in seq_len(nrow(th))) {
  e <- hydroEvents::eventPOT(d$stage, threshold = th$stage[k], min.diff = mindiff, out.style = "summary")
  if (is.null(e) || !nrow(e)) next
  for (j in seq_len(nrow(e))) {
    rows[[length(rows) + 1]] <- data.frame(category = th$category[k], category_stage = th$stage[k],
      date = format(d$t[e$srt[j]], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"), end = format(d$t[e$end[j]], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
      hours_above = round(as.numeric(difftime(d$t[e$end[j]], d$t[e$srt[j]], units = "hours")) + step / 60, 3),
      stage = e$max[j], peak_time = format(d$t[e$which.max[j]], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
      hours_first_exceedance_to_peak = round(as.numeric(difftime(d$t[e$which.max[j]], d$t[e$srt[j]], units = "hours")), 3))
  }
}
res <- if (length(rows)) do.call(rbind, rows) else data.frame(category = character(), category_stage = numeric(), date = character(), end = character(),
  hours_above = numeric(), stage = numeric(), peak_time = character(), hours_first_exceedance_to_peak = numeric())
path <- out("flood_category_exceedance.csv"); write.csv(res, path, row.names = FALSE)
top <- if (nrow(res)) res$category[which.max(res$category_stage)] else NULL
complete(list(output_file = path, runs = nrow(res), highest_category = top, max_stage_m = max(d$stage),
  max_stage_time = format(d$t[which.max(d$stage)], "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"), sampling_minutes = step,
  categories = setNames(as.list(th$stage), th$category), min_separation_steps = mindiff, function_used = "hydroEvents::eventPOT"))

