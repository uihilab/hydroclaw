# Reference values for the method-coverage fixtures that come from a reference
# implementation (the package the method graph names for the method), run in
# HydroClaw's private R library. Called by experiments/prepare_coverage.py.
#
#   Rscript coverage_reference.R export <work>              package data sets -> CSV
#   Rscript coverage_reference.R reference <work> <cov> <refs>  reference values
suppressPackageStartupMessages(library(jsonlite))
args <- commandArgs(TRUE)
mode <- args[1]
work <- args[2]

w <- function(df, f) {
  dir.create(dirname(f), recursive = TRUE, showWarnings = FALSE)
  write.csv(df, f, row.names = FALSE, na = "")
}

if (mode == "export") {
  e <- new.env()
  data("portpirie", package = "ismev", envir = e)
  w(data.frame(year = e$portpirie$Year, sea_level_m = e$portpirie$SeaLevel), file.path(work, "portpirie.csv"))
  data("rain", package = "ismev", envir = e)
  w(data.frame(day = seq_along(e$rain), rain_mm = as.numeric(e$rain)), file.path(work, "rain.csv"))
  ap <- datasets::AirPassengers
  w(data.frame(year = as.integer(floor(time(ap) + 1e-6)), month = as.integer(cycle(ap)), passengers = as.numeric(ap)), file.path(work, "airpassengers.csv"))
  data("engel", package = "quantreg", envir = e)
  w(data.frame(income = e$engel$income, foodexp = e$engel$foodexp), file.path(work, "engel.csv"))

  # EGRET user-guide example (Choptank River nitrate), with the results of the
  # fitted model distributed in the package.
  el <- EGRET::Choptank_eList
  s <- el$Sample
  w(data.frame(date = s$Date, conc_low_mgl = s$ConcLow, conc_high_mgl = s$ConcHigh, uncensored = s$Uncen), file.path(work, "choptank_sample.csv"))
  w(data.frame(date = el$Daily$Date, discharge_cms = el$Daily$Q), file.path(work, "choptank_daily.csv"))
  ay <- EGRET::setupYears(el$Daily, paLong = 12, paStart = 10)
  w(data.frame(water_year = as.integer(trunc(ay$DecYear + 0.5)), conc_mgl = ay$Conc, flux_kg_day = ay$Flux,
               fn_conc_mgl = ay$FNConc, fn_flux_kg_day = ay$FNFlux), file.path(work, "choptank_annual.csv"))
  fb <- EGRET::fluxBiasStat(el$Sample)
  w(data.frame(statistic = "flux_bias", value = as.numeric(fb[3])), file.path(work, "choptank_fluxbias.csv"))
  info <- el$INFO
  write(toJSON(list(site = info$station.nm, parameter = info$paramShortName, units = info$param.units,
                    windowY = info$windowY, windowQ = info$windowQ, windowS = info$windowS,
                    minNumObs = info$minNumObs, minNumUncen = info$minNumUncen, edgeAdjust = isTRUE(info$edgeAdjust)),
               auto_unbox = TRUE), file.path(work, "choptank_info.json"))
  cat("export: ok\n")
  quit(save = "no")
}

cov <- args[3]
refs <- args[4]
stat <- function(id, names, values) w(data.frame(statistic = names, value = as.numeric(values)), file.path(refs, id, "expected.csv"))

# ── Relative sea-level trend: GLS with AR(1) errors after removing the mean seasonal cycle
if (mode == "sealevel") {
  sl <- read.csv(file.path(work, "sealevel_monthly.csv"), colClasses = c(station = "character"))
  out <- do.call(rbind, lapply(split(sl, sl$station), function(d) {
    d$y <- d$msl_m - ave(d$msl_m, d$month)
    d$t <- d$year + (d$month - 0.5) / 12
    d$idx <- (d$year - min(d$year)) * 12 + d$month
    f <- nlme::gls(y ~ t, data = d, correlation = nlme::corAR1(form = ~ idx), method = "ML")
    se <- sqrt(diag(vcov(f)))[["t"]]
    data.frame(station = d$station[1], trend_mm_yr = 1000 * coef(f)[["t"]], ci95_mm_yr = 1000 * 1.96 * se)
  }))
  w(out, file.path(refs, "trend.gls_ar1", "expected.csv"))
  cat("sealevel: ok\n")
  quit(save = "no")
}

# ── Trend and change point on annual mean flow ─────────────────────────────
ann <- read.csv(file.path(work, "annual_flow.csv"))
x <- ann$mean_flow_cfs
yrs <- ann$water_year
mk <- trend::mk.test(x)
stat("trend.mann_kendall_sen", c("S", "var_S", "z", "p_value", "sen_slope"),
     c(mk$estimates[["S"]], mk$estimates[["varS"]], mk$statistic, mk$p.value, trend::sens.slope(x)$estimates))
hr <- modifiedmk::mmkh(x)
stat("trend.mk_hamed_rao", c("z_corrected", "p_value_corrected", "var_S_corrected", "sen_slope"), hr[c(1, 2, 9, 7)])
pt <- trend::pettitt.test(x)
# Change points: one row per series, so the change year is compared exactly.
w(data.frame(series = "annual_mean_flow", K = as.numeric(pt$statistic), change_year = yrs[pt$estimate], p_value = pt$p.value),
  file.path(refs, "changepoint.pettitt", "expected.csv"))
sn <- trend::snh.test(x, m = 100)
w(data.frame(series = "annual_mean_flow", T = as.numeric(sn$statistic), change_year = yrs[sn$estimate]),
  file.path(refs, "changepoint.snht", "expected.csv"))
cp <- changepoint::cpt.meanvar(log(x), method = "PELT", penalty = "MBIC", minseglen = 5, test.stat = "Normal")
k <- changepoint::cpts(cp)
w(data.frame(series = "annual_mean_flow", n_changes = length(k), change_years = if (length(k)) paste(yrs[k], collapse = ";") else "none"),
  file.path(refs, "changepoint.pelt", "expected.csv"))
lb <- Box.test(x, lag = 10, type = "Ljung-Box")
r <- acf(x, lag.max = 3, plot = FALSE)$acf[2:4]
stat("acf.ljungbox", c("Q", "p_value", "r1", "r2", "r3"), c(lb$statistic, lb$p.value, r))
ar <- arima(log(x), order = c(1, 0, 0), method = "ML")
stat("arima.ml", c("ar1", "intercept", "sigma2", "loglik"), c(ar$coef[["ar1"]], ar$coef[["intercept"]], ar$sigma2, ar$loglik))

mon <- read.csv(file.path(work, "monthly_flow.csv"))
mts <- ts(mon$mean_flow_cfs, start = c(mon$year[1], mon$month[1]), frequency = 12)
sk <- trend::smk.test(mts)
stat("trend.seasonal_kendall", c("S", "var_S", "z", "p_value", "sen_slope"),
     c(sk$estimates[["S"]], sk$estimates[["varS"]], sk$statistic, sk$p.value, trend::sea.sens.slope(mts)))

# ── Climate division: PET, SPI, SPEI ───────────────────────────────────────
cl <- read.csv(file.path(work, "climdiv.csv"))
lat <- fromJSON(file.path(work, "climdiv.json"))$latitude
tsm <- function(v) ts(v, start = c(cl$year[1], cl$month[1]), frequency = 12)
cap <- function(f) { r <- NULL; invisible(capture.output(r <- f())); r }
pet_t <- as.numeric(cap(function() SPEI::thornthwaite(tsm(cl$tmean_c), lat)))
pet_h <- as.numeric(cap(function() SPEI::hargreaves(tsm(cl$tmin_c), tsm(cl$tmax_c), lat = lat)))
w(data.frame(year = cl$year, month = cl$month, pet_mm = round(pet_t, 4)), file.path(refs, "pet.thornthwaite", "expected.csv"))
w(data.frame(year = cl$year, month = cl$month, pet_mm = round(pet_h, 4)), file.path(refs, "pet.hargreaves", "expected.csv"))
idx <- function(f, v, name) {
  out <- data.frame(year = cl$year, month = cl$month)
  for (k in c(3, 12)) out[[paste0(name, k)]] <- as.numeric(cap(function() f(tsm(v), k))$fitted)
  out[complete.cases(out), ]
}
w(idx(function(d, k) SPEI::spi(d, k, distribution = "Gamma", fit = "ub-pwm"), cl$precip_mm, "spi"),
  file.path(refs, "spi.gamma_pwm", "expected.csv"))
# The SPEI input carries the Thornthwaite PET so the fixture tests SPEI alone.
w(data.frame(year = cl$year, month = cl$month, precip_mm = cl$precip_mm, pet_mm = round(pet_t, 4)),
  file.path(cov, "spei.loglogistic", "input.csv"))
w(idx(function(d, k) SPEI::spei(d, k, distribution = "log-Logistic", fit = "ub-pwm"), cl$precip_mm - round(pet_t, 4), "spei"),
  file.path(refs, "spei.loglogistic", "expected.csv"))

# ── Annual peaks: L-moments, GEV and LP3 by L-moments ──────────────────────
pk <- read.csv(file.path(work, "peaks.csv"))$peak_cfs
lm4 <- lmom::samlmu(pk, nmom = 4)
stat("lmoments.unbiased", c("l1", "l2", "t3", "t4"), lm4)
g <- lmom::pelgev(lm4)
T <- c(2, 10, 50, 100)
stat("gev.lmoments", c("location", "scale", "shape_k", paste0("q", T)), c(g, lmom::quagev(1 - 1 / T, g)))
p3 <- lmom::pelpe3(lmom::samlmu(log10(pk), nmom = 3))
aep <- c(0.5, 0.1, 0.02, 0.01)
stat("ffa.lmoments", c("mu_log10", "sigma_log10", "gamma_log10", paste0("q_aep", aep)), c(p3, 10^lmom::quape3(1 - aep, p3)))
cat("reference: ok\n")
