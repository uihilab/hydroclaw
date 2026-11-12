# At-site IDF: a GEV fitted by L-moments to the annual maxima of each duration (Hosking 1990,
# lmom), depths for each return period, depths made non-decreasing with duration (NOAA Atlas 14
# practice, Bonnin et al. 2011), and intensities as depth over duration. Confidence limits from a
# parametric bootstrap of the fitted GEV (1,000 samples of the record length, seed 1990).
# Input: file, an annual-maxima table with one column per duration named
# precipitation_<duration>_<unit> (as precip.annual_maxima.durations writes it, e.g.
# precipitation_24h_mm). Params: return_periods, confidence.
p <- inputs()
if (is.null(p$file)) fail("input 'file' (annual maxima by duration) is missing")
d <- read.csv(p$file, check.names = FALSE)
cols <- grep("^precipitation_[0-9.]+(min|h|d)_(mm|in)$", names(d), value = TRUE)
if (!length(cols)) fail(sprintf("no duration columns named precipitation_<duration>_<unit> (columns: %s)", paste(names(d), collapse = ", ")))
hours_of <- function(s) {
  m <- regmatches(s, regexec("^([0-9.]+)(min|h|d)$", s))[[1]]
  as.numeric(m[2]) * c(min = 1 / 60, h = 1, d = 24)[[m[3]]]
}
dur <- sub("^precipitation_(.*)_(mm|in)$", "\\1", cols)
unit <- sub("^precipitation_.*_(mm|in)$", "\\1", cols[1])
hrs <- vapply(dur, hours_of, numeric(1))
o <- order(hrs); cols <- cols[o]; dur <- dur[o]; hrs <- hrs[o]
Tr <- if (is.null(p$return_periods)) c(2, 5, 10, 25, 50, 100, 200, 500, 1000) else as.numeric(unlist(p$return_periods))
conf <- if (is.null(p$confidence)) 0.9 else as.numeric(p$confidence)
F <- 1 - 1 / Tr
set.seed(1990)
rows <- list(); fits <- list(); short <- character()
for (i in seq_along(cols)) {
  x <- d[[cols[i]]]; x <- x[is.finite(x)]
  if (length(x) < 10) { short <- c(short, sprintf("%s (%d years)", dur[i], length(x))); next }
  par <- lmom::pelgev(lmom::samlmu(x))
  q <- lmom::quagev(F, par)
  boot <- t(replicate(1000, lmom::quagev(F, lmom::pelgev(lmom::samlmu(lmom::quagev(runif(length(x)), par))))))
  lo <- apply(boot, 2, stats::quantile, (1 - conf) / 2, na.rm = TRUE)
  hi <- apply(boot, 2, stats::quantile, 1 - (1 - conf) / 2, na.rm = TRUE)
  rows[[dur[i]]] <- data.frame(duration = dur[i], duration_hours = hrs[i], return_period = Tr, depth = q, lower = lo, upper = hi)
  fits[[dur[i]]] <- data.frame(duration = dur[i], years = length(x), xi = par[["xi"]], alpha = par[["alpha"]], k = par[["k"]])
}
if (!length(rows)) fail(sprintf("every duration has fewer than 10 annual maxima: %s", paste(short, collapse = ", ")))
r <- do.call(rbind, rows)
# depths non-decreasing with duration at each return period (and the limits with them)
adjusted <- 0
for (T in Tr) {
  k <- which(r$return_period == T); k <- k[order(r$duration_hours[k])]
  for (v in c("depth", "lower", "upper")) {
    cm <- cummax(r[[v]][k]); if (v == "depth") adjusted <- adjusted + sum(cm > r[[v]][k] + 1e-12); r[[v]][k] <- cm
  }
}
r$intensity <- r$depth / r$duration_hours
names(r)[names(r) == "depth"] <- paste0("depth_", unit)
names(r)[names(r) == "lower"] <- paste0("depth_lower_", unit)
names(r)[names(r) == "upper"] <- paste0("depth_upper_", unit)
names(r)[names(r) == "intensity"] <- paste0("intensity_", unit, "_h")
path <- out("idf_return_levels.csv"); write.csv(r, path, row.names = FALSE)
fpath <- out("idf_gev_fits.csv"); write.csv(do.call(rbind, fits), fpath, row.names = FALSE)
complete(list(output_file = path, fit = fpath, durations = unname(dur[dur %in% names(rows)]), return_periods = Tr,
              confidence = conf, bootstrap = "1000 parametric GEV samples, seed 1990",
              depths_raised_for_monotonicity = adjusted, skipped_short_records = short, units = unit,
              distribution = "GEV by L-moments (lmom::pelgev; k > 0 is a bounded upper tail)"))
