# GEV return levels with profile-likelihood limits (extRemes, Coles 2001 sec. 3.3.3).
# extRemes profiles one return period at a time and needs a search range (xrange) that holds both
# limits; without one it returns the estimate's neighbourhood as both limits. The range starts at
# the normal-approximation interval, widened until each limit is inside it; a limit that is never
# bracketed fails the step rather than being reported.
# Inputs: file (annual maxima: one numeric column, or file_column). Params: return_periods
# (default 2, 5, 10, 25, 50, 100), alpha (default 0.05).
p <- inputs()
if (is.null(p$file)) fail("input 'file' (annual maxima) is missing")
d <- read.csv(p$file, check.names = FALSE)
col <- if (!is.null(p$file_column)) p$file_column else {
  num <- names(d)[vapply(d, is.numeric, logical(1))]
  stem <- tools::file_path_sans_ext(basename(p$file))
  named <- num[num == stem | startsWith(num, paste0(stem, "_"))]
  # annual maxima tables carry year and coverage columns besides the value
  num <- setdiff(num, c("year", "coverage", "n", "count"))
  if (length(named) == 1) named else if (length(num) == 1) num else fail(sprintf("give file_column; numeric columns: %s", paste(num, collapse = ", ")))
}
x <- d[[col]]; x <- x[is.finite(x)]
if (length(x) < 10) fail(sprintf("%d annual maxima; a GEV fit needs at least 10", length(x)))
periods <- if (is.null(p$return_periods)) c(2, 5, 10, 25, 50, 100) else as.numeric(unlist(p$return_periods))
alpha <- if (is.null(p$alpha)) 0.05 else as.numeric(p$alpha)
fit <- extRemes::fevd(x, type = "GEV")
normal <- extRemes::ci.fevd(fit, alpha = alpha, type = "return.level", return.period = periods)
grDevices::pdf(NULL)
rows <- lapply(seq_along(periods), function(i) {
  est <- normal[i, 2]; half <- max(normal[i, 3] - est, est - normal[i, 1], abs(est) * 0.05)
  for (widen in c(1.5, 3, 6, 12)) {
    xr <- c(est - widen * half, est + widen * half)
    r <- tryCatch(as.numeric(extRemes::ci.fevd(fit, alpha = alpha, type = "return.level", return.period = periods[i],
                                               method = "proflik", xrange = xr, nint = 400)), error = function(e) NULL)
    # a limit at the edge of the search range was not found inside it
    if (!is.null(r) && all(is.finite(r)) && r[1] < r[2] && r[2] < r[3] && r[1] > xr[1] && r[3] < xr[2]) return(r)
  }
  fail(sprintf("profile likelihood did not bracket the %g-year return level within +-%g normal half-widths", periods[i], 12))
})
grDevices::dev.off()
out_tab <- data.frame(return_period_years = periods, return_level = vapply(rows, `[`, 0, 2),
                      ci_low = vapply(rows, `[`, 0, 1), ci_high = vapply(rows, `[`, 0, 3))
path <- out("return_levels.csv"); write.csv(out_tab, path, row.names = FALSE)
par <- fit$results$par
complete(list(output_file = path, column = col, n_years = length(x), confidence = 1 - alpha,
              method = "Stationary GEV MLE; profile-likelihood intervals (extRemes::ci.fevd, method = 'proflik')",
              location = unname(par["location"]), scale = unname(par["scale"]), shape = unname(par["shape"]),
              caution = "Return periods longer than the record are extrapolations"))
