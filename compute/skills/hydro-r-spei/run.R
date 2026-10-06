# hydro-r-spei/run.R
# SPEI (Vicente-Serrano et al. 2010) or SPI (McKee et al. 1993) with the SPEI
# R package, the index authors' reference implementation (Beguería et al. 2014).
#   SPEI: log-logistic distribution fitted to the climatic water balance P - PET
#   SPI:  gamma distribution fitted to precipitation
# Parameters are fitted by unbiased probability-weighted moments ("ub-pwm",
# the package default) per calendar month over the whole record.
#
# Params (SKILL_PARAM_*):
#   file | precip_file   monthly CSV, contiguous months (required)
#   index                spei (default) | spi
#   precip_col           default precip_mm
#   pet_col              default pet_mm (SPEI only)
#   date_col             default date
#   scales               JSON array, default [3, 6, 12]
#   output_dir           default Analysis/outputs

source(file.path(Sys.getenv("HYDROCLAW_SHARED"), "hydroclaw.R"))
suppressWarnings(suppressPackageStartupMessages(library(SPEI)))

emit(type = "start", message = "SPEI package drought index starting")
file <- param("file", param("precip_file"))
if (is.null(file)) fail("Parameter 'file' (or 'precip_file') is required")
index <- tolower(param("index", "spei"))
if (!index %in% c("spei", "spi")) fail(sprintf("index must be spei or spi, got '%s'", index))
precip_col <- param("precip_col", "precip_mm")
pet_col <- param("pet_col", "pet_mm")
date_col <- param("date_col", "date")
scales <- as.integer(unlist(param("scales", c(3, 6, 12))))

if (!file.exists(file)) fail(sprintf("File not found: %s", file))
df <- utils::read.csv(file, stringsAsFactors = FALSE, check.names = FALSE)
need <- c(date_col, precip_col, if (index == "spei") pet_col)
missing <- setdiff(need, names(df))
if (length(missing)) {
  fail(sprintf("Column(s) %s not in %s; available: %s", paste(missing, collapse = ", "),
               basename(file), paste(names(df), collapse = ", ")))
}
df$date <- as.Date(substr(df[[date_col]], 1, 10))
df <- df[!is.na(df$date), ]
df <- df[order(df$date), ]
p <- suppressWarnings(as.numeric(df[[precip_col]]))
if (nrow(df) < 24) fail(sprintf("Need at least 24 monthly values, parsed %d", nrow(df)))
mi <- as.integer(format(df$date, "%Y")) * 12L + as.integer(format(df$date, "%m"))
if (any(diff(mi) != 1L)) {
  fail("Input must be contiguous monthly totals (one row per month). Aggregate daily data first (transform.resample, target_freq=monthly, agg=sum).")
}
if (any(is.na(p))) fail(sprintf("%d months have no precipitation value; fill or shorten the record", sum(is.na(p))))

x <- if (index == "spei") {
  pet <- suppressWarnings(as.numeric(df[[pet_col]]))
  if (any(is.na(pet))) fail(sprintf("%d months have no PET value", sum(is.na(pet))))
  p - pet
} else p

start <- as.integer(c(format(df$date[1], "%Y"), format(df$date[1], "%m")))
series <- ts(x, start = start, frequency = 12)
out <- data.frame(date = format(df$date, "%Y-%m-%d"))
summary <- list()
for (k in scales) {
  fit <- if (index == "spei") spei(series, k, verbose = FALSE) else spi(series, k, verbose = FALSE)
  v <- as.numeric(fit$fitted)
  v[!is.finite(v)] <- NA
  col <- sprintf("%s_%d", toupper(index), k)
  out[[col]] <- round(v, 4)
  valid <- v[!is.na(v)]
  if (!length(valid)) fail(sprintf("%s could not be computed at scale %d", toupper(index), k))
  last <- tail(valid, 1)
  summary[[col]] <- list(valid_values = length(valid), min = round(min(valid), 3), max = round(max(valid), 3),
                         latest = round(last, 3))
  emit(type = "progress", message = sprintf("%s: %d values, range %.2f to %.2f", col, length(valid), min(valid), max(valid)))
}

dir <- output_dir()
out_file <- file.path(dir, sprintf("%s_timeseries_speipkg.csv", index))
utils::write.csv(out, out_file, row.names = FALSE, na = "")
years <- nrow(df) / 12
complete(list(
  method = sprintf("%s, SPEI R package %s, %s distribution, ub-pwm fit", toupper(index),
                   as.character(packageVersion("SPEI")), if (index == "spei") "log-logistic" else "gamma"),
  index = index,
  index_name = if (index == "spei") "Standardized Precipitation-Evapotranspiration Index (SPEI)" else "Standardized Precipitation Index (SPI)",
  distribution = if (index == "spei") "log-logistic" else "gamma",
  package_version = as.character(packageVersion("SPEI")),
  water_balance_note = if (index == "spei") " The climatic water balance was monthly precipitation minus reference evapotranspiration." else "",
  output_file = out_file,
  record_months = nrow(df),
  record_years = round(years, 1),
  scales_computed = scales,
  summary = summary,
  claim_result = list(record_years = round(years, 1), record_gt_30yr = years >= 30, all_scales_computed = TRUE)
))
