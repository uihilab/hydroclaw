# Apply a fitted power-law rating (rating_model.json from rating.curve.fit: Q = a (h - h0)^b) to the
# stages of a table: stages at or below h0 give zero flow; stages outside the fitted stage range are
# flagged as extrapolated. With a discharge column (measurements), also the residual in percent of
# the rated value. Inputs: file (date + stage [+ discharge]), model (the JSON).
p <- inputs()
if (is.null(p$file)) fail("input 'file' is missing")
if (is.null(p$model)) fail("input 'model' (rating_model.json) is missing")
m <- jsonlite::fromJSON(p$model)
for (k in c("a", "b", "h0")) if (is.null(m[[k]])) fail(sprintf("model has no '%s'; it must be a power-law rating JSON", k))
d <- read.csv(p$file, check.names = FALSE)
pick <- function(want, pat) {
  if (!is.null(want) && want %in% names(d)) return(want)
  hit <- names(d)[grepl(pat, tolower(names(d))) & vapply(d, is.numeric, logical(1))]
  if (length(hit)) hit[1] else NA
}
hc <- pick(if (!is.null(p$stage_col)) p$stage_col else m$stage_column, "stage|gage_height|^gh_")
if (is.na(hc)) fail(sprintf("no stage column (columns: %s)", paste(names(d), collapse = ", ")))
qc <- pick(if (!is.null(p$discharge_col)) p$discharge_col else m$discharge_column, "discharge|flow")
h <- as.numeric(d[[hc]])
rated <- ifelse(!is.na(h) & h > m$h0, m$a * pmax(h - m$h0, 0)^m$b, ifelse(is.na(h), NA, 0))
unit <- if (!is.na(qc) && grepl("_(cfs|cms|m3s)$", qc)) sub(".*_(cfs|cms|m3s)$", "\\1", qc) else "cfs"
dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time")][1]
res <- data.frame(stage = h)
names(res) <- hc
if (!is.na(dc)) res <- cbind(date = substr(as.character(d[[dc]]), 1, 10), res)
if (!is.na(qc)) res[[paste0("measured_", unit)]] <- as.numeric(d[[qc]])
res[[paste0("rated_", unit)]] <- rated
if (!is.na(qc)) res$residual_pct <- ifelse(rated > 0, 100 * (as.numeric(d[[qc]]) - rated) / rated, NA)
res$extrapolated <- !is.na(h) & (h < m$stage_min | h > m$stage_max)
path <- out("rated_discharge.csv"); write.csv(res, path, row.names = FALSE)
complete(c(list(output_file = path, rows = nrow(res), extrapolated = sum(res$extrapolated), below_h0 = sum(h <= m$h0, na.rm = TRUE)),
  if (!is.na(qc)) list(median_residual_pct = stats::median(res$residual_pct, na.rm = TRUE),
                       mean_abs_residual_pct = mean(abs(res$residual_pct), na.rm = TRUE)) else list()))

