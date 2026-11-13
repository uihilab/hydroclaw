# Output rows are dated by the last day of the target period. Seasonal water-supply forecast by
# principal-components regression (Garen 1992; NRCS practice),
# with pls::pcr (Mevik and Wehrens 2007). For each water year the predictors are, at every snow
# station, SWE on the forecast date and precipitation accumulated from the start of the water year
# through that date; the target is the streamflow volume (m3) over the target period. Predictors
# are standardized; the number of components is the one with the lowest leave-one-out (jackknife)
# RMSE unless n_components is given. Hindcasts are the leave-one-out predictions; forecast
# quantiles for each exceedance probability are the fitted value plus the standard normal quantile
# of the non-exceedance probability times the jackknife standard error (Garen 1992).
# Inputs: predictors = daily station CSV (long format with a station column), or a list of station
# files, with
# SWE (snow_water_equivalent[_mm|_in], swe) and accumulated water-year precipitation
# (precipitation_cumulative[_mm]) or complete daily precipitation (precipitation[_mm|_in], prcp);
# flow = daily discharge (discharge [m3 s-1], discharge_cms or discharge_cfs, flow_cfs).
# Params: forecast_date (04-01), target_period (["04-01", "07-31"]), n_components, exceedance
# ([0.1, 0.3, 0.5, 0.7, 0.9]), year_start_month (10), min_years (15).
suppressPackageStartupMessages(library(pls))
p <- inputs()
num <- function(v, d) if (is.null(v)) d else as.numeric(unlist(v))
fd <- if (is.null(p$forecast_date)) "04-01" else p$forecast_date
tp <- if (is.null(p$target_period)) c("04-01", "07-31") else unlist(p$target_period)
exc <- num(p$exceedance, c(0.1, 0.3, 0.5, 0.7, 0.9))
m0 <- num(p$year_start_month, 10)
miny <- num(p$min_years, 15)
read_dated <- function(key) {
  if (is.null(p[[key]])) fail(sprintf("input '%s' is missing", key))
  read_dated_path(p[[key]], key)
}
read_dated_path <- function(path, key) {
  x <- utils::read.csv(path, check.names = FALSE)
  dc <- names(x)[tolower(names(x)) %in% c("date", "datetime", "time")][1]
  if (is.na(dc)) fail(sprintf("input '%s' has no date column", key))
  x$.date <- as.Date(substr(as.character(x[[dc]]), 1, 10)); x[!is.na(x$.date), ]
}
to_mm <- c(mm = 1, cm = 10, m = 1000, `in` = 25.4)
pick <- function(x, names_, units, what) {
  for (n in names_) {
    if (n %in% tolower(names(x))) return(list(col = names(x)[tolower(names(x)) == n][1], f = 1))
    cand <- names(x)[startsWith(tolower(names(x)), paste0(n, "_")) & substring(tolower(names(x)), nchar(n) + 2) %in% names(units)]
    if (length(cand) == 1) return(list(col = cand, f = units[[substring(tolower(cand), nchar(n) + 2)]]))
  }
  fail(sprintf("no %s column (columns: %s)", what, paste(names(x), collapse = ", ")))
}
# predictors: one long-format file, or several station files (one per fetch step)
pf <- unlist(p$predictors)
if (!length(pf)) fail("input 'predictors' is missing")
pr <- do.call(rbind, lapply(seq_along(pf), function(i) {
  x <- read_dated_path(pf[[i]], "predictors")
  if (!"station" %in% names(x)) x$station <- if (length(pf) > 1) sprintf("station%d", i) else "station"
  x[, unique(c(".date", "station", setdiff(names(x), c(".date", "station"))))]
}))
if (!"station" %in% names(pr)) pr$station <- "station"
sw <- pick(pr, c("snow_water_equivalent", "swe", "wteq"), to_mm, "SWE")
# water-year-to-date precipitation: the accumulated gauge (SNOTEL PREC, precipitation_cumulative) on the
# forecast date when the file has it, otherwise the sum of daily precipitation over complete windows
pc <- tryCatch(pick(pr, c("precipitation_cumulative"), to_mm, "accumulated precipitation"), error = function(e) NULL)
pp <- if (is.null(pc)) pick(pr, c("precipitation", "prcp", "precip"), to_mm, "daily precipitation") else NULL
q <- read_dated("flow")
qq <- pick(q, c("discharge", "flow", "streamflow"), c(cms = 1, m3s = 1, cfs = 0.028316846592), "discharge")
wy <- function(d) as.integer(format(d, "%Y")) + (as.integer(format(d, "%m")) >= m0 & m0 > 1)
day_in <- function(y, mmdd) { m <- as.integer(substr(mmdd, 1, 2)); as.Date(sprintf("%d-%s", if (m >= m0 && m0 > 1) y - 1 else y, mmdd)) }
years <- sort(unique(wy(pr$.date)))
rows <- list()
for (y in years) {
  t <- day_in(y, fd); s0 <- day_in(y, sprintf("%02d-01", m0))
  r <- list(water_year = y)
  for (st in unique(pr$station)) {
    x <- pr[pr$station == st, ]
    tag <- gsub("[^A-Za-z0-9]+", "_", st)
    v <- x[[sw$col]][x$.date == t] * sw$f
    r[[paste0("swe_", tag)]] <- if (length(v) == 1) v else NA
    if (!is.null(pc)) {
      a <- x[[pc$col]][x$.date == t] * pc$f
      r[[paste0("wytd_precip_", tag)]] <- if (length(a) == 1) a else NA
    } else {
      pv <- x[[pp$col]][x$.date >= s0 & x$.date <= t] * pp$f
      r[[paste0("wytd_precip_", tag)]] <- if (sum(is.finite(pv)) == as.numeric(t - s0) + 1) sum(pv) else NA
    }
  }
  a <- day_in(y, tp[1]); b <- day_in(y, tp[2])
  qw <- q[q$.date >= a & q$.date <= b, ]
  r$volume_m3 <- if (nrow(qw) == as.numeric(b - a) + 1 && all(is.finite(qw[[qq$col]]))) sum(qw[[qq$col]] * qq$f) * 86400 else NA
  rows[[length(rows) + 1]] <- r
}
tab <- do.call(rbind, lapply(rows, as.data.frame))
preds <- setdiff(names(tab), c("water_year", "volume_m3"))
ok <- stats::complete.cases(tab[, preds, drop = FALSE])
train <- tab[ok & is.finite(tab$volume_m3), ]
if (nrow(train) < miny) fail(sprintf("%d years have all predictors and the target volume; at least %d are needed", nrow(train), miny))
X <- train[, preds, drop = FALSE]
maxc <- min(length(preds), nrow(train) - 2)
fit <- pcr(volume_m3 ~ ., data = cbind(volume_m3 = train$volume_m3, X), ncomp = maxc, scale = TRUE, validation = "LOO")
cv <- RMSEP(fit, estimate = "CV", intercept = FALSE)$val[1, 1, ]
k <- if (!is.null(p$n_components)) as.integer(p$n_components) else as.integer(which.min(cv))
loo <- fit$validation$pred[, 1, k]
se <- sqrt(mean((train$volume_m3 - loo)^2))
nse_loo <- 1 - sum((train$volume_m3 - loo)^2) / sum((train$volume_m3 - mean(train$volume_m3))^2)
allx <- tab[ok, , drop = FALSE]
fitted_all <- as.numeric(predict(fit, newdata = allx[, preds, drop = FALSE], ncomp = k))
res <- data.frame(date = format(vapply(allx$water_year, function(y) as.numeric(day_in(y, tp[2])), 0) + as.Date("1970-01-01")), water_year = allx$water_year, observed_volume_m3 = allx$volume_m3, fitted_m3 = round(fitted_all))
res$loo_hindcast_m3 <- NA; res$loo_hindcast_m3[match(train$water_year, res$water_year)] <- round(loo)
for (e in exc) res[[sprintf("exceed_%02d_m3", round(100 * e))]] <- round(pmax(0, fitted_all + stats::qnorm(1 - e) * se))
path <- out("water_supply_forecast.csv"); utils::write.csv(res, path, row.names = FALSE)
co <- coef(fit, ncomp = k, intercept = TRUE)[, 1, 1]
model <- list(method = "principal-components regression (pls::pcr), predictors standardized", ncomp = k, predictors = preds,
              coefficients_original_scale = as.list(co), jackknife_se_m3 = se, loo_nse = nse_loo, loo_rmsep_by_ncomp = as.list(cv),
              years = nrow(train), forecast_date = fd, target_period = tp, exceedance = exc)
mpath <- out("forecast_model.json")
writeLines(jsonlite::toJSON(model, auto_unbox = TRUE, digits = NA, pretty = TRUE), mpath)
complete(list(output_file = path, outputs = list(model = mpath), years_fitted = nrow(train), predictors = preds, ncomp = k,
              jackknife_se_m3 = round(se), loo_nse = round(nse_loo, 3), mean_volume_m3 = round(mean(train$volume_m3)),
              `function` = "pls::pcr"))

