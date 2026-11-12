# Snow water equivalent from daily snow depth with the nixmass package (Winkler et al. 2021).
# MODE (set per library entry): st10 (Sturm et al. 2010, density by day of season and snow class),
# jo09 (Jonas et al. 2009, Swiss regions, month and elevation), pi16 (Pistocchi 2016, day of year),
# gu19 (Guyennon et al. 2019, Italian Alps, quadratic in day of year), delta.snow (Winkler et al. 2021,
# layer compaction from depth changes) or hs2swe (Magnusson et al. 2025).
# Inputs: file = daily CSV with a date column and snow depth (snow_depth[_m|_cm|_mm|_in], snwd, hs);
# snow_depth_column chooses one. nixmass needs a gap-free daily record in metres: days are checked
# to be consecutive and gaps fail (fill them first, qaqc.gap_fill); negative depths (sensor noise)
# are set to 0 and counted. delta.snow and hs2swe need the record to start snow-free.
# Params: snowclass (st10: alpine, maritime, prairie, tundra, taiga), elevation_m and region_jo09
# (jo09: 1-7), region_gu19 (gu19: italy, southwest, central, southeast), rho_0 and k (pi16).
MODE <- __MODE__
suppressPackageStartupMessages(library(nixmass))
p <- inputs()
if (is.null(p$file)) fail("input 'file' (daily snow depth) is missing")
x <- utils::read.csv(p$file, check.names = FALSE)
dc <- names(x)[tolower(names(x)) %in% c("date", "datetime", "time", "timestamp")][1]
if (is.na(dc)) fail("input 'file' has no date column")
dates <- as.Date(substr(as.character(x[[dc]]), 1, 10))
to_m <- c(m = 1, cm = 0.01, mm = 0.001, `in` = 0.0254)
col <- p$snow_depth_column
unit <- ""
if (is.null(col)) {
  for (n in c("snow_depth", "snwd", "hs", "depth")) {
    if (n %in% tolower(names(x))) { col <- names(x)[tolower(names(x)) == n][1]; break }
    cand <- names(x)[startsWith(tolower(names(x)), paste0(n, "_")) & substring(tolower(names(x)), nchar(n) + 2) %in% names(to_m)]
    if (length(cand) == 1) { col <- cand; unit <- substring(tolower(cand), nchar(n) + 2); break }
  }
} else {
  if (!col %in% names(x)) fail(sprintf("input 'file' has no column '%s'", col))
  u <- sub("^.*_", "", tolower(col)); if (u %in% names(to_m)) unit <- u
}
if (is.null(col)) fail(sprintf("input 'file' has no snow depth column (columns: %s); give snow_depth_column", paste(names(x), collapse = ", ")))
hs <- suppressWarnings(as.numeric(x[[col]])) * (if (nzchar(unit)) to_m[[unit]] else 1)
keep <- !is.na(dates)
d <- data.frame(date = dates[keep], hs = hs[keep])
d <- d[order(d$date), ]
d <- d[!duplicated(d$date), ]
if (nrow(d) < 30) fail("fewer than 30 days of snow depth")
if (any(diff(d$date) != 1)) fail("the snow-depth record has missing dates; nixmass needs consecutive days")
if (any(!is.finite(d$hs))) fail(sprintf("snow depth has %d missing values; fill them first (qaqc.gap_fill)", sum(!is.finite(d$hs))))
neg <- sum(d$hs < 0)
d$hs[d$hs < 0] <- 0
d$date <- format(d$date, "%Y-%m-%d")
num <- function(v, default) if (is.null(v)) default else as.numeric(v)
swe <- tryCatch(switch(MODE,
  st10 = swe.st10(d, snowclass.st10 = if (is.null(p$snowclass)) fail("st10 needs snowclass (alpine, maritime, prairie, tundra or taiga)") else p$snowclass),
  jo09 = swe.jo09(d, alt = if (is.null(p$elevation_m)) fail("jo09 needs elevation_m") else as.numeric(p$elevation_m),
                  region.jo09 = if (is.null(p$region_jo09)) fail("jo09 needs region_jo09 (Swiss region 1-7)") else as.integer(p$region_jo09)),
  pi16 = swe.pi16(d, rho_0 = num(p$rho_0, 200), K = num(p$k, 1)),
  gu19 = swe.gu19(d, region.gu19 = if (is.null(p$region_gu19)) fail("gu19 needs region_gu19 (italy, southwest, central or southeast)") else p$region_gu19),
  delta.snow = swe.delta.snow(d),
  hs2swe = hs2swe(d),
  fail(sprintf("unknown mode %s", MODE))), error = function(e) fail(sprintf("nixmass %s failed: %s", MODE, conditionMessage(e))))
res <- data.frame(date = d$date, snow_depth_m = d$hs, snow_water_equivalent_mm = round(as.numeric(swe), 2))
path <- out("swe_from_depth.csv")
utils::write.csv(res, path, row.names = FALSE)
fn <- c(st10 = "swe.st10", jo09 = "swe.jo09", pi16 = "swe.pi16", gu19 = "swe.gu19", delta.snow = "swe.delta.snow", hs2swe = "hs2swe")[[MODE]]
complete(list(output_file = path, rows = nrow(res), model = MODE, column_used = col, negative_depths_set_to_zero = neg,
              na_values = sum(is.na(swe)), peak_swe_mm = suppressWarnings(max(swe, na.rm = TRUE)),
              `function` = paste0("nixmass::", fn)))
