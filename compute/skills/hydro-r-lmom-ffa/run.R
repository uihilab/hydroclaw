# hydro-r-lmom-ffa/run.R
# Flood frequency by L-moments (Hosking 1990) with the lmomco R package.
# Distribution: gev (default), glo, gno, pe3, or lp3 (Pearson III on log10).
# Confidence limits by parametric simulation (lmomco::genci.simple): samples
# of the record length are drawn from the fitted distribution, refitted by
# L-moments, and the requested quantile's empirical limits are reported.
#
# Same inputs and output layout as hydro-flood-frequency, so the two are
# interchangeable in a plan:
#   file (daily flows or annual peaks), date_col, flow_col, confidence,
#   distribution, nsim, min_days_per_year, output_dir

source(file.path(Sys.getenv("HYDROCLAW_SHARED"), "hydroclaw.R"))
suppressWarnings(suppressPackageStartupMessages(library(lmomco)))

emit(type = "start", message = "L-moment flood frequency analysis starting")
file <- param("file", required = TRUE)
date_col <- param("date_col", "date")
flow_col <- param("flow_col", "flow_cfs")
conf <- param("confidence", 0.9, numeric = TRUE)
dist <- tolower(param("distribution", "gev"))
nsim <- as.integer(param("nsim", 1000, numeric = TRUE))
min_days <- as.integer(param("min_days_per_year", 330, numeric = TRUE))
if (!dist %in% c("gev", "glo", "gno", "pe3", "lp3")) fail(sprintf("distribution must be gev, glo, gno, pe3 or lp3, got '%s'", dist))

s <- read_series(file, date_col, flow_col, "Streamflow")
if (!nrow(s)) fail(sprintf("No valid (%s, %s) rows in %s", date_col, flow_col, basename(file)))
mon <- as.integer(format(s$date, "%m"))
s$wy <- as.integer(format(s$date, "%Y")) + ifelse(mon >= 10, 1L, 0L)
counts <- table(s$wy)
series_type <- if (max(counts) == 1) "annual_peaks" else "daily"
keep <- if (series_type == "daily") as.integer(names(counts)[counts >= min_days]) else as.integer(names(counts))
dropped <- setdiff(as.integer(names(counts)), keep)
s <- s[s$wy %in% keep, ]
idx <- tapply(seq_len(nrow(s)), s$wy, function(i) i[which.max(s$value[i])])
ams <- s[unlist(idx), ]
ams <- ams[ams$value > 0, ]
n <- nrow(ams)
emit(type = "progress", message = sprintf("%s: %d water years%s", series_type, n,
                                          if (length(dropped)) sprintf(", %d incomplete years dropped", length(dropped)) else ""))
if (n < 10) fail(sprintf("Need >= 10 water years of annual peaks, have %d", n))

x <- if (dist == "lp3") log10(ams$value) else ams$value
type <- if (dist == "lp3") "pe3" else dist
lm <- lmoms(x)
par <- lmom2par(lm, type = type)
if (is.null(par)) fail(sprintf("L-moments are outside the valid range of the %s distribution", dist))
back <- function(q) if (dist == "lp3") 10^q else q

T <- c(2, 5, 10, 25, 50, 100, 200, 500)
F <- 1 - 1 / T
# One simulation for all return periods: nsim samples of the record length,
# each refitted once, instead of a separate simulation per quantile.
set.seed(17)
sims <- t(vapply(seq_len(nsim), function(i) {
  p <- lmom2par(lmoms(rlmomco(n, par)), type = type)
  if (is.null(p)) rep(NA_real_, length(F)) else qlmomco(F, p)
}, numeric(length(F))))
a <- (1 - conf) / 2
tab <- data.frame(return_period_yr = T, exceedance_prob = round(1 / T, 4),
                  flow_cfs = round(back(qlmomco(F, par)), 1),
                  ci_low_cfs = round(back(apply(sims, 2, quantile, a, na.rm = TRUE)), 1),
                  ci_high_cfs = round(back(apply(sims, 2, quantile, 1 - a, na.rm = TRUE)), 1))
emit(type = "progress", message = sprintf("%s by L-moments: Q100 = %.0f cfs", toupper(dist), tab$flow_cfs[T == 100]))

dir <- output_dir()
stem <- tools::file_path_sans_ext(basename(file))
out_csv <- file.path(dir, sprintf("%s_flood_frequency_%s_lmom.csv", stem, dist))
utils::write.csv(tab, out_csv, row.names = FALSE)

ord <- order(-ams$value)
p <- seq_len(n) / (n + 1)
ams_tab <- data.frame(water_year = ams$wy[ord], peak_date = format(ams$date[ord], "%Y-%m-%d"),
                      annual_peak_cfs = ams$value[ord], rank = seq_len(n),
                      weibull_exceedance_prob = round(p, 4), empirical_return_period_yr = round(1 / p, 2))
ams_csv <- file.path(dir, sprintf("%s_ams.csv", stem))
utils::write.csv(ams_tab, ams_csv, row.names = FALSE)

# L-kurtosis of the sample vs. that implied by the fitted distribution: a
# small difference means the distribution reproduces the sample's shape.
tau4_fit <- par2lmom(par)$ratios[4]
complete(list(
  method = sprintf("%s by L-moments (lmomco %s), %g%% limits by parametric simulation (nsim=%d)",
                   if (dist == "lp3") "Log-Pearson III" else toupper(dist), as.character(packageVersion("lmomco")), 100 * conf, nsim),
  output_file = out_csv,
  outputs = list(out_csv, ams_csv),
  series_type = series_type,
  distribution = dist,
  distribution_name = c(gev = "generalized extreme value (GEV)", glo = "generalized logistic", gno = "generalized normal",
                        pe3 = "Pearson Type III", lp3 = "log-Pearson Type III")[[dist]],
  package_version = as.character(packageVersion("lmomco")),
  confidence_pct = round(100 * conf),
  n_years = n,
  water_years = c(min(ams$wy), max(ams$wy)),
  incomplete_years_dropped = dropped,
  parameters = as.list(par$para),
  l_moments = list(l1 = lm$lambdas[1], l2 = lm$lambdas[2], t3 = lm$ratios[3], t4 = lm$ratios[4]),
  tau4_fitted = unname(tau4_fit),
  confidence_level = conf,
  return_periods = tab,
  q100_cfs = tab$flow_cfs[T == 100],
  claim_result = list(at_least_10_peaks = TRUE, record_gt_30yr = n >= 30,
                      lkurtosis_fit_pass = abs(lm$ratios[4] - tau4_fit) < 0.05, n_years = n)
))
