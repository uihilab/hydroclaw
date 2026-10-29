library(VineCopula)

inp <- inputs()
df <- read.csv(inp$file, stringsAsFactors = FALSE)
df <- df[!is.na(df$skew_surge_m) & !is.na(df$flow_cfs), ]
df$year <- as.integer(substr(df$date, 1, 4))

# Annual surge maxima and concurrent (+-3 day window) maximum discharge
years <- sort(unique(df$year))
ann_rows <- list()
df$dt <- as.Date(df$date)

for (yr in years) {
  sub <- df[df$year == yr, ]
  if (nrow(sub) >= 180) {
    idx <- which.max(sub$skew_surge_m)
    peak_dt <- sub$dt[idx]
    win <- df[abs(as.numeric(df$dt - peak_dt)) <= 3, ]
    ann_rows[[length(ann_rows) + 1]] <- data.frame(
      year = yr,
      skew_surge_m = sub$skew_surge_m[idx],
      flow_cfs = max(win$flow_cfs, na.rm = TRUE)
    )
  }
}
ann <- do.call(rbind, ann_rows)
if (nrow(ann) < 10) fail("Insufficient annual pairs for copula fit")

u1 <- pobs(ann$skew_surge_m)
u2 <- pobs(ann$flow_cfs)

fit <- BiCopSelect(u1, u2, familyset = NA, selectioncrit = "AIC", indeptest = TRUE)

rps <- if (!is.null(inp$return_periods)) as.numeric(unlist(inp$return_periods)) else c(10, 50, 100)
rows <- list()
for (rp in rps) {
  u <- 1 - 1 / rp
  c_uu <- BiCopCDF(u, u, fit)
  p_and <- max(1e-9, 1 - 2 * u + c_uu)
  p_or <- max(1e-9, 1 - c_uu)
  rp_and <- 1 / p_and
  rp_or <- 1 / p_or
  rp_indep_and <- rp * rp
  rows[[length(rows) + 1]] <- data.frame(
    marginal_return_period_years = rp,
    copula_family = fit$familyname,
    copula_code = fit$family,
    par = fit$par,
    par2 = fit$par2,
    aic = fit$AIC,
    kendall_tau = fit$tau,
    and_return_period_years = rp_and,
    or_return_period_years = rp_or,
    indep_and_return_period_years = rp_indep_and
  )
}
res <- do.call(rbind, rows)
out_path <- out("joint_copula.csv")
write.csv(res, out_path, row.names = FALSE)

complete(list(
  output_file = out_path,
  copula_family = fit$familyname,
  aic = as.numeric(fit$AIC),
  kendall_tau = as.numeric(fit$tau),
  and_rp_10yr = as.numeric(res$and_return_period_years[res$marginal_return_period_years == 10][1]),
  and_rp_100yr = as.numeric(res$and_return_period_years[res$marginal_return_period_years == 100][1])
))

