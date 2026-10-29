library(ismev)

inp <- inputs()
df <- read.csv(inp$file, stringsAsFactors = FALSE)
x <- as.numeric(df$skew_surge_m)
x <- x[!is.na(x)]
if (length(x) < 5) fail("Insufficient annual maxima for GEV fit")

rps <- if (!is.null(inp$return_periods)) as.numeric(unlist(inp$return_periods)) else c(2, 5, 10, 25, 50, 100)
fit <- gev.fit(x, show = FALSE)
mle <- fit$mle
cov_mat <- fit$cov

# Profile likelihood confidence intervals via root-finding on profile deviance
prof_ci <- function(fit_obj, m, rl_hat, se_rl, conf = 0.95) {
  p <- 1 / m
  yp <- -log(1 - p)
  mu0 <- fit_obj$mle[1]
  sig0 <- fit_obj$mle[2]
  xi0 <- fit_obj$mle[3]
  nll_min <- fit_obj$nllh
  crit <- qchisq(conf, 1) / 2
  data_x <- fit_obj$data

  prof_dev <- function(zp) {
    obj <- function(par) {
      sig <- par[1]
      xi <- par[2]
      if (sig <= 1e-6) return(1e10)
      mu <- if (abs(xi) < 1e-6) zp + sig * log(yp) else zp + (sig / xi) * (1 - yp^(-xi))
      y <- 1 + xi * (data_x - mu) / sig
      if (any(y <= 0)) return(1e10)
      length(data_x) * log(sig) + (1 + 1 / xi) * sum(log(y)) + sum(y^(-1 / xi))
    }
    opt <- tryCatch(optim(c(sig0, xi0), obj, method = "Nelder-Mead"), error = function(e) NULL)
    if (is.null(opt) || opt$value >= 1e9) return(1e5)
    (opt$value - nll_min) - crit
  }

  step <- max(se_rl, 0.02)
  low <- tryCatch({
    lo_b <- rl_hat - 4 * step
    for (k in 1:6) {
      if (prof_dev(lo_b) > 0) break
      lo_b <- rl_hat - (4 * 2^k) * step
    }
    uniroot(prof_dev, c(lo_b, rl_hat))$root
  }, error = function(e) rl_hat - 1.96 * se_rl)

  high <- tryCatch({
    hi_b <- rl_hat + 4 * step
    for (k in 1:6) {
      if (prof_dev(hi_b) > 0) break
      hi_b <- rl_hat + (4 * 2^k) * step
    }
    uniroot(prof_dev, c(rl_hat, hi_b))$root
  }, error = function(e) rl_hat + 1.96 * se_rl)

  c(low, high)
}

rows <- list()
for (rp in rps) {
  p <- 1 / rp
  yp <- -log(1 - p)
  mu <- mle[1]; sig <- mle[2]; xi <- mle[3]
  rl <- if (abs(xi) < 1e-6) mu - sig * log(yp) else mu - (sig / xi) * (1 - yp^(-xi))
  # Delta method SE
  d_mu <- 1
  d_sig <- if (abs(xi) < 1e-6) -log(yp) else -(1 - yp^(-xi)) / xi
  d_xi <- if (abs(xi) < 1e-6) 0 else sig * (1 - yp^(-xi)) / (xi^2) - (sig / xi) * (yp^(-xi)) * log(yp)
  grad <- c(d_mu, d_sig, d_xi)
  se_rl <- sqrt(max(1e-8, as.numeric(t(grad) %*% cov_mat %*% grad)))
  ci <- prof_ci(fit, rp, rl, se_rl)
  rows[[length(rows) + 1]] <- data.frame(
    return_period_years = rp,
    return_level_m = rl,
    ci_low_m = ci[1],
    ci_high_m = ci[2]
  )
}

res <- do.call(rbind, rows)
out_path <- out("surge_levels.csv")
write.csv(res, out_path, row.names = FALSE)

rl100 <- res[res$return_period_years == 100, ]
complete(list(
  output_file = out_path,
  location = mle[1],
  scale = mle[2],
  shape = mle[3],
  rl_10yr_m = res$return_level_m[res$return_period_years == 10],
  rl_100yr_m = rl100$return_level_m,
  rl_100yr_ci_low_m = rl100$ci_low_m,
  rl_100yr_ci_high_m = rl100$ci_high_m
))

