# GR4J daily rainfall-runoff model (Perrin et al. 2003) with airGR: calibrated with Michel's
# algorithm on one period, evaluated on another. MODE (set per library entry): "gr4j", or
# "cemaneige" for GR4J with the CemaNeige snow module (Valery et al. 2014; needs temperature and
# elevation_m; one elevation layer unless hypsometry is given).
# Inputs (as the graph names them): file = daily precipitation (mm/day) and potential ET (mm/day);
# observed = daily discharge (mm/day, or cfs / m3/s with the drainage area); temperature (degC,
# optional; gives Oudin PET from latitude when file has no PET); site = table with a drainage_area
# column (km2, or _mi2). Any of these may be columns of file instead. Columns are found by name or
# given as precipitation_column, pet_column, temperature_column, flow_column. Params:
# calibration_period / validation_period = [start, end] (default: halves of the record),
# warmup_years (default 1), objective (kge default, nse, nse_sqrt), latitude, drainage_area_km2.
MODE <- __MODE__
suppressPackageStartupMessages(library(airGR))
p <- inputs()
if (is.null(p$file)) fail("input 'file' (daily forcing and discharge) is missing")
dated <- function(key) {
  x <- read.csv(p[[key]], check.names = FALSE)
  dc <- names(x)[tolower(names(x)) %in% c("date", "datetime", "time")][1]
  if (is.na(dc)) fail(sprintf("input '%s' has no date column", key))
  x$.date <- as.Date(substr(as.character(x[[dc]]), 1, 10)); x[[dc]] <- NULL; x[!is.na(x$.date), ]
}
d <- dated("file")
for (k in c("observed", "temperature")) if (!is.null(p[[k]])) d <- merge(d, dated(k), by = ".date", all.x = TRUE, suffixes = c("", paste0("_", k)))
d <- d[order(d$.date), ]
if (any(diff(d$.date) != 1)) fail("the record must be daily without missing dates (gaps in values are allowed in discharge only)")
pick <- function(given, pattern, what, required = TRUE) {
  if (!is.null(given)) { if (!given %in% names(d)) fail(sprintf("no column '%s'", given)); return(given) }
  c <- grep(pattern, names(d), ignore.case = TRUE, value = TRUE)
  if (length(c) == 1) return(c)
  if (required) fail(sprintf("cannot tell which column is %s (%s); give %s_column", what, if (length(c)) paste(c, collapse = ", ") else "none matches", what))
  NULL
}
pc <- pick(p$precipitation_column, "^(precip|prcp|ppt|rain|p_mm)", "precipitation")
tc <- pick(p$temperature_column, "^(temp|tmean|t2m|tavg)", "temperature", required = FALSE)
ec <- pick(p$pet_column, "^(pet|e0|etp|potential_?e|reference_e)", "pet", required = MODE == "gr4j" && is.null(tc))
qc <- pick(p$flow_column, "^(flow|q_|q$|discharge|streamflow)", "flow")
P <- d[[pc]]; if (any(!is.finite(P))) fail("precipitation has missing values; fill them first")

if (!is.null(ec)) { E <- d[[ec]]; pet_source <- ec } else {
  if (is.null(tc)) fail("give potential ET or temperature")
  if (is.null(p$latitude)) fail("Oudin PET from temperature needs the catchment latitude")
  E <- PE_Oudin(JD = as.POSIXlt(d$.date)$yday + 1, Temp = d[[tc]], Lat = as.numeric(p$latitude), LatUnit = "deg")
  pet_source <- "Oudin (2005) from temperature"
}
area <- if (!is.null(p$drainage_area_km2)) as.numeric(p$drainage_area_km2) else if (!is.null(p$drainage_area_mi2)) as.numeric(p$drainage_area_mi2) * 2.589988 else NA
if (is.na(area) && !is.null(p$site)) {
  st <- read.csv(p$site, check.names = FALSE); ac <- grep("^drain", names(st), ignore.case = TRUE, value = TRUE)[1]
  if (!is.na(ac) && nrow(st) == 1) area <- as.numeric(st[[ac]]) * (if (grepl("mi2|sqmi|_mi", ac)) 2.589988 else 1)
}
Q <- d[[qc]]
to_m3s <- if (grepl("_cfs$", qc) || identical(p$flow_units, "cfs")) 0.028316846592 else if (grepl("_(cms|m3s|m3_s)$", qc) || identical(p$flow_units, "m3/s")) 1 else NA
if (!is.na(to_m3s)) {
  if (is.na(area)) fail("discharge in cfs or m3/s needs drainage_area_km2 or drainage_area_mi2")
  Q <- Q * to_m3s * 86400 / (area * 1e3)   # m3/s over km2 -> mm/day
} else if (!grepl("mm", qc) && !identical(p$flow_units, "mm/day")) fail(sprintf("cannot tell the units of '%s'; give flow_units (mm/day, cfs or m3/s)", qc))

snow <- MODE == "cemaneige"
model <- if (snow) RunModel_CemaNeigeGR4J else RunModel_GR4J
if (snow) {
  if (is.null(tc) || is.null(p$elevation_m)) fail("CemaNeige needs a temperature column and the catchment elevation_m")
  hyps <- if (!is.null(p$hypsometry)) as.numeric(unlist(p$hypsometry)) else rep(as.numeric(p$elevation_m), 101)
  I <- CreateInputsModel(model, DatesR = as.POSIXct(d$.date, tz = "UTC"), Precip = P, PotEvap = E, TempMean = d[[tc]],
                         ZInputs = as.numeric(p$elevation_m), HypsoData = hyps, NLayers = 1)
} else I <- CreateInputsModel(model, DatesR = as.POSIXct(d$.date, tz = "UTC"), Precip = P, PotEvap = E)

period <- function(x, default) {
  r <- if (is.null(x)) default else as.Date(unlist(x))
  i <- which(d$.date >= r[1] & d$.date <= r[2]); if (length(i) < 365) fail(sprintf("period %s to %s holds under a year of days", r[1], r[2])); i
}
warm <- 365 * (if (is.null(p$warmup_years)) 1 else as.numeric(p$warmup_years))
mid <- d$.date[1] + floor(as.numeric(diff(range(d$.date))) / 2)
cal <- period(p$calibration_period, c(d$.date[1] + warm, mid))
val <- period(p$validation_period, if (is.null(p$calibration_period)) c(mid + 1, max(d$.date)) else c(max(d$.date[cal]) + 1, max(d$.date)))
crit_name <- tolower(if (is.null(p$objective)) "kge" else p$objective)
crit <- switch(crit_name, kge = ErrorCrit_KGE, nse = ErrorCrit_NSE, nse_sqrt = ErrorCrit_NSE,
               fail(sprintf("objective must be kge, nse or nse_sqrt, not %s", crit_name)))
trans <- if (crit_name == "nse_sqrt") "sqrt" else ""

run_opts <- function(idx) {
  w <- seq(max(1, idx[1] - warm), idx[1] - 1); w <- if (idx[1] > 1) w else NULL
  suppressWarnings(CreateRunOptions(model, InputsModel = I, IndPeriod_Run = idx, IndPeriod_WarmUp = if (is.null(w)) 0L else w))
}
crit_on <- function(ro, idx) CreateInputsCrit(crit, InputsModel = I, RunOptions = ro, Obs = Q[idx], transfo = trans)
ro_c <- run_opts(cal)
cal_out <- Calibration_Michel(InputsModel = I, RunOptions = ro_c, InputsCrit = crit_on(ro_c, cal),
                              CalibOptions = CreateCalibOptions(model, Calibration_Michel), FUN_MOD = model, verbose = FALSE)
par <- cal_out$ParamFinalR
score <- function(idx) {
  ro <- run_opts(idx); om <- model(InputsModel = I, RunOptions = ro, Param = par); sim <- om$Qsim; o <- Q[idx]; ok <- is.finite(o)
  k <- ErrorCrit_KGE(CreateInputsCrit(ErrorCrit_KGE, InputsModel = I, RunOptions = ro, Obs = o), om, verbose = FALSE)$CritValue
  list(sim = sim, nse = 1 - sum((sim[ok] - o[ok])^2) / sum((o[ok] - mean(o[ok]))^2), kge = k,
       pbias = 100 * (sum(sim[ok]) - sum(o[ok])) / sum(o[ok]))
}
sc <- score(cal); sv <- score(val)
names(par) <- if (snow) c("X1_mm", "X2_mm_d", "X3_mm", "X4_d", "CN1", "CN2") else c("X1_mm", "X2_mm_d", "X3_mm", "X4_d")
sim <- data.frame(date = d$.date[c(cal, val)], period = rep(c("calibration", "validation"), c(length(cal), length(val))),
                  observed_mm_d = Q[c(cal, val)], simulated_mm_d = c(sc$sim, sv$sim))
path <- out("gr4j_simulation.csv"); write.csv(sim, path, row.names = FALSE)
complete(c(as.list(round(par, 4)), list(
  output_file = path, criterion = crit_name, pet = pet_source,
  calibration_period = paste(range(d$.date[cal]), collapse = " to "), validation_period = paste(range(d$.date[val]), collapse = " to "),
  kge_calibration = sc$kge, nse_calibration = sc$nse, pbias_calibration = sc$pbias,
  kge_validation = sv$kge, nse_validation = sv$nse, pbias_validation = sv$pbias, warmup_days = warm)))
