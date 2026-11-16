# Seasonal and whole-record KGE (Gupta et al. 2009) with r, alpha and beta, NSE and percent bias of a
# simulated against an observed daily series, with bootstrap intervals and jackknife-after-bootstrap
# standard errors from gumboot::bootjack (Clark et al. 2021): whole water years are resampled with
# replacement (n_boot), and dropped one at a time (jackknife). A season pools its months across years;
# a water year enters a season when it has more than min_days paired days with both flows >= 0.
# gumboot's own interval for KGE and NSE is its p05-p95; the reported lower/upper come from the same
# bootstrap samples (same seed) at alpha/2 and 1-alpha/2, so every metric has an interval.
# Inputs: file (observed), simulated; each a date column and discharge (or obs_col / sim_col), and a site
# column when there are several gauges. Params: seasons {name: [months]}, include_all, n_boot, alpha,
# water_year_month (10), min_years (gumboot default 10), min_days (season 60, whole record 100), seed.
p <- inputs()
suppressPackageStartupMessages(library(gumboot))
for (k in c("file", "simulated")) if (is.null(p[[k]])) fail(sprintf("input '%s' is missing", k))
rd <- function(path, col, what) {
  d <- suppressWarnings(read.csv(path, check.names = FALSE, colClasses = c(site = "character")))
  dc <- intersect(c("date", "datetime", "time"), names(d))[1]
  if (is.na(dc)) fail(sprintf("the %s file has no date column (columns: %s)", what, paste(names(d), collapse = ", ")))
  if (is.null(col)) col <- "discharge"
  if (!col %in% names(d)) fail(sprintf("the %s file has no '%s' column (columns: %s); give it as %s", what, col,
    paste(names(d), collapse = ", "), if (what == "observed") "obs_col" else "sim_col"))
  x <- data.frame(date = as.Date(substr(as.character(d[[dc]]), 1, 10)), v = suppressWarnings(as.numeric(d[[col]])),
                  site = if ("site" %in% names(d)) as.character(d$site) else "")
  x <- x[!is.na(x$date), ]
  if (anyDuplicated(x[, c("site", "date")])) fail(sprintf("the %s series has more than one value per day; resample it to daily means first", what))
  x
}
o <- rd(p$file, p$obs_col, "observed"); s <- rd(p$simulated, p$sim_col, "simulated")
if (all(o$site == "") || all(s$site == "")) {
  if (length(unique(o$site)) > 1 || length(unique(s$site)) > 1) fail("one series has several sites and the other has no site column; cannot pair them")
  o$site <- ""; s$site <- ""
}
m <- merge(o, s, by = c("site", "date"), suffixes = c("_obs", "_sim"))
m <- m[is.finite(m$v_obs) & is.finite(m$v_sim), ]
if (!nrow(m)) fail("the observed and simulated series share no day with both values")
seasons <- if (is.null(p$seasons)) list(DJF = c(12, 1, 2), MAM = 3:5, JJA = 6:8, SON = 9:11) else lapply(p$seasons, as.integer)
if (is.null(p$include_all) || isTRUE(p$include_all) || identical(p$include_all, "true")) seasons <- c(list(all = 1:12), seasons)
nb <- if (is.null(p$n_boot)) 1000 else as.integer(p$n_boot)
a <- if (is.null(p$alpha)) 0.05 else as.numeric(p$alpha)
wym <- if (is.null(p$water_year_month)) 10 else as.integer(p$water_year_month)
miny <- if (is.null(p$min_years)) 10 else as.integer(p$min_years)
seed <- if (is.null(p$seed)) 1 else as.integer(p$seed)
q <- function(x) { x <- x[is.finite(x)]; if (length(x) < 2) return(c(NA, NA, NA)); unname(quantile(x, c(a / 2, 0.5, 1 - a / 2))) }
rows <- list(); skipped <- list()
for (st in unique(m$site)) for (sn in names(seasons)) {
  f <- m[m$site == st & as.integer(format(m$date, "%m")) %in% seasons[[sn]], ]
  flows <- data.frame(date = f$date, obs = f$v_obs, sim = f$v_sim)
  md <- if (!is.null(p$min_days)) as.integer(p$min_days) else if (sn == "all") 100 else 60
  wy <- ifelse(as.integer(format(flows$date, "%m")) >= wym, as.integer(format(flows$date, "%Y")) + 1, as.integer(format(flows$date, "%Y")))
  ok <- flows$obs > -1e-10 & flows$sim > -1e-10
  ny <- sum(table(wy[ok]) > md)
  if (ny < miny) { skipped[[length(skipped) + 1]] <- sprintf("%s %s: %d water years with > %d days (min_years %d)", st, sn, ny, md, miny); next }
  flows <- flows[wy %in% as.integer(names(which(table(wy[ok]) > md))), ]   # only the valid years, so gumboot's year count matches
  g <- bootjack(flows, GOF_stat = c("NSE", "KGE"), nSample = nb, waterYearMonth = wym, minDays = md, minYears = miny, seed = seed)
  smp <- bootjack(flows, GOF_stat = c("NSE", "KGE"), nSample = nb, waterYearMonth = wym, minDays = md, minYears = miny, seed = seed, returnSamples = TRUE)
  b <- smp$statsBoot; j <- smp$statsJack
  der <- function(z) list(kge = z$KGE, nse = z$NSE, r = z$rProd, alpha = sqrt(z$varSim) / sqrt(z$varObs), beta = z$meanSim / z$meanObs,
                          pbias = 100 * (z$meanSim - z$meanObs) / z$meanObs)
  B <- der(b); J <- der(j)
  for (mt in names(B)) {
    xb <- B[[mt]][-1]; xj <- J[[mt]][-1]; qq <- q(xb); nj <- sum(is.finite(xj))
    gr <- if (mt %in% c("kge", "nse")) g[g$GOF_stat == toupper(mt), ] else NULL
    rows[[length(rows) + 1]] <- data.frame(site = st, season = sn, metric = mt, score = B[[mt]][1], lower = qq[1], median = qq[2], upper = qq[3],
      se_boot = sd(xb, na.rm = TRUE), se_jack = sqrt((nj - 1) / nj * sum((xj - mean(xj, na.rm = TRUE))^2, na.rm = TRUE)),
      gumboot_p05 = if (length(gr$p05)) gr$p05 else NA, gumboot_p95 = if (length(gr$p95)) gr$p95 else NA,
      se_jab = if (length(gr$seJab)) gr$seJab else NA, water_years = ny, days = nrow(flows))
  }
}
if (!length(rows)) fail(paste0("no season has enough water years for the bootstrap: ", paste(unlist(skipped), collapse = "; ")))
res <- do.call(rbind, rows)
if (all(res$site == "")) res$site <- NULL
path <- out("seasonal_skill.csv"); write.csv(res, path, row.names = FALSE)
kall <- res[res$season == "all" & res$metric == "kge", ]
complete(list(output_file = path, rows = nrow(res), seasons = names(seasons), n_boot = nb, alpha = a, interval = sprintf("%g %% bootstrap percentile", 100 * (1 - a)),
  water_year_month = wym, kge_all = if (nrow(kge <- kall)) as.list(setNames(round(kall$score, 4), if (is.null(kall$site)) "all" else kall$site)) else NULL,
  skipped = unlist(skipped), function_used = "gumboot::bootjack (jackknife-after-bootstrap, Clark et al. 2021)"))
