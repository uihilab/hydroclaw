# Non-stationary GEV by maximum likelihood (extRemes::fevd, Gilleland and Katz 2016; Coles 2001
# ch. 6): location (and optionally log-scale or shape) linear in a covariate, compared with the
# stationary GEV by the likelihood-ratio (deviance) test and by AIC. Effective return levels for
# every year of record, and at chosen covariate values (make.qcov).
# Inputs: file (annual maxima: date + value), covariate (optional table: date + value; matched by
# water year, Oct-Sep, and averaged within a water year). Without a covariate file the covariate is
# time: water years since the first year of record (named covariate, year and time in formulas).
# Params: value_col, covariate_col, location_fun (~covariate), scale_fun (~1; anything else fits the
# log scale), shape_fun (~1), covariate_values, return_periods.
p <- inputs()
if (is.null(p$file)) fail("input 'file' (annual maxima) is missing")
rd <- function(path, what) {
  d <- read.csv(path, check.names = FALSE)
  dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time")][1]
  if (is.na(dc)) fail(sprintf("input '%s' has no date column", what))
  d$.date <- as.Date(substr(as.character(d[[dc]]), 1, 10)); d <- d[!is.na(d$.date), ]
  d$.wy <- as.integer(format(d$.date, "%Y")) + (as.integer(format(d$.date, "%m")) >= 10)
  d
}
numcol <- function(d, want, what) {
  if (!is.null(want) && nzchar(want)) {
    if (!want %in% names(d)) fail(sprintf("input '%s' has no column '%s' (columns: %s)", what, want, paste(names(d), collapse = ", ")))
    return(want)
  }
  num <- value_columns(setdiff(names(d)[vapply(d, is.numeric, logical(1))], ".wy"), d)
  if (length(num) != 1) fail(sprintf("input '%s' has %d numeric columns (%s); give the column to use", what, length(num), paste(num, collapse = ", ")))
  num
}
pk <- rd(p$file, "file"); vc <- numcol(pk, p$value_col, "file")
pk <- pk[is.finite(pk[[vc]]), ]
pk <- pk[order(pk$.wy, -pk[[vc]]), ]; pk <- pk[!duplicated(pk$.wy), ]   # one maximum per water year
d <- data.frame(date = pk$.date, water_year = pk$.wy, x = pk[[vc]])
cov_name <- "water years since the first year"
if (!is.null(p$covariate)) {
  cv <- rd(p$covariate, "covariate"); cc <- numcol(cv, p$covariate_col, "covariate")
  a <- stats::aggregate(cv[[cc]], list(water_year = cv$.wy), mean, na.rm = TRUE); names(a)[2] <- "covariate"
  n0 <- nrow(d); d <- merge(d, a[is.finite(a$covariate), ], by = "water_year"); cov_name <- cc
  if (nrow(d) < n0) message(sprintf("%d maxima without a covariate value left out", n0 - nrow(d)))
} else d$covariate <- d$water_year - min(d$water_year)
d$year <- d$water_year - min(d$water_year); d$time <- d$year
d <- d[order(d$water_year), ]
if (nrow(d) < 20) fail(sprintf("only %d annual maxima; a non-stationary GEV needs at least 20", nrow(d)))
fml <- function(x, def) stats::as.formula(if (is.null(x) || !nzchar(x)) def else x)
lf <- fml(p$location_fun, "~covariate"); sf <- fml(p$scale_fun, "~1"); shf <- fml(p$shape_fun, "~1")
phi <- length(attr(stats::terms(sf), "term.labels")) > 0
Tr <- if (is.null(p$return_periods)) c(2, 10, 50, 100) else as.numeric(unlist(p$return_periods))
# The likelihood is maximized on x / cf (cf a power of ten near the median) so that the optimizer
# works on parameters of order one; the GEV is location-scale equivariant, so location and scale
# parameters and return levels are multiplied back by cf (log-scale terms shifted by log cf) and
# the negative log-likelihoods shifted by n log cf (deviance and AIC differences unchanged).
cf <- 10^floor(log10(stats::median(d$x))); xo <- d$x; d$x <- d$x / cf
fit0 <- extRemes::fevd(x, data = d, type = "GEV", method = "MLE")
fit1 <- extRemes::fevd(x, data = d, location.fun = lf, scale.fun = sf, shape.fun = shf, use.phi = phi, type = "GEV", method = "MLE")
lr <- extRemes::lr.test(fit0, fit1)
k0 <- length(fit0$results$par); k1 <- length(fit1$results$par)
nllh0 <- fit0$results$value + nrow(d) * log(cf); nllh1 <- fit1$results$value + nrow(d) * log(cf)
unscale <- function(par) { n <- names(par); par[grepl("^(mu|location|sigma|scale)", n)] <- par[grepl("^(mu|location|sigma|scale)", n)] * cf
  if ("phi0" %in% n) par[["phi0"]] <- par[["phi0"]] + log(cf); par }
se1 <- tryCatch(sqrt(diag(extRemes::parcov.fevd(fit1))), error = function(e) rep(NA_real_, k1))
se1 <- stats::setNames(se1, names(fit1$results$par)); se1[grepl("^(mu|location|sigma|scale)", names(se1))] <- se1[grepl("^(mu|location|sigma|scale)", names(se1))] * cf
fit1$results$par <- unscale(fit1$results$par); fit0$results$par <- unscale(fit0$results$par)
fit1$x <- xo; fit0$x <- xo; d$x <- xo
rl <- matrix(as.numeric(extRemes::return.level(fit1, return.period = Tr)), nrow = nrow(d))
colnames(rl) <- paste0("rl_", Tr)
frame <- data.frame(date = d$date, water_year = d$water_year, covariate = d$covariate, d$x, rl, check.names = FALSE)
names(frame)[4] <- vc
path <- out("nonstationary_return_levels.csv"); write.csv(frame, path, row.names = FALSE)
rl0 <- as.numeric(extRemes::return.level(fit0, return.period = Tr))
# Effective return levels at chosen covariate values (one-term location formulas only).
at <- NULL
lterm <- attr(stats::terms(lf), "term.labels")
if (length(lterm) == 1 && lterm %in% names(d)) {
  cvv <- if (!is.null(p$covariate_values)) as.numeric(unlist(p$covariate_values)) else as.numeric(stats::quantile(d[[lterm]], c(0.1, 0.5, 0.9)))
  vals <- list(mu1 = cvv)
  if (phi && identical(attr(stats::terms(sf), "term.labels"), lterm)) vals$phi1 <- cvv
  q <- extRemes::make.qcov(fit1, vals = vals, nr = length(cvv))
  r <- matrix(as.numeric(extRemes::return.level(fit1, return.period = Tr, qcov = q)), nrow = length(cvv))
  at <- data.frame(covariate = cvv, r); names(at) <- c("covariate", paste0("rl_", Tr))
  write.csv(at, out("return_levels_at_covariate.csv"), row.names = FALSE)
}
fit <- list(location_fun = deparse(lf), scale_fun = deparse(sf), shape_fun = deparse(shf), log_scale = phi,
  covariate = cov_name, year_origin = min(d$water_year), n = nrow(d),
  parameters = as.list(fit1$results$par), standard_errors = as.list(stats::setNames(se1, names(fit1$results$par))),
  stationary_parameters = as.list(fit0$results$par), nllh_stationary = nllh0, nllh_nonstationary = nllh1,
  deviance = unname(lr$statistic), df = unname(lr$parameter), p_value = lr$p.value,
  aic_stationary = 2 * nllh0 + 2 * k0, aic_nonstationary = 2 * nllh1 + 2 * k1,
  stationary_return_levels = as.list(stats::setNames(rl0, paste0("rl_", Tr))),
  return_levels_at_covariate = at)
jp <- out("nonstationary_gev_fit.json")
writeLines(jsonlite::toJSON(fit, auto_unbox = TRUE, digits = NA, pretty = TRUE, null = "null", na = "null"), jp)
complete(c(list(output_file = path, fit = jp, n = nrow(d), covariate = cov_name, location_fun = deparse(lf),
  deviance = unname(lr$statistic), p_value = lr$p.value, aic_stationary = 2 * nllh0 + 2 * k0, aic_nonstationary = 2 * nllh1 + 2 * k1,
  preferred = if (lr$p.value < 0.05) "non-stationary" else "stationary"), as.list(fit1$results$par),
  stats::setNames(as.list(rl0), paste0("stationary_rl_", Tr)),
  if (!is.null(at)) list(return_levels_at_covariate = at) else list()))
