# compute/skills/_shared/hydroclaw.R
# Skill I/O contract for R skills, identical to the Python skills':
# inputs arrive as SKILL_PARAM_<KEY> environment variables, progress and the
# final result are printed as one JSON object per line, and the last line has
# type "complete" or "error".
#
# Usage in a skill's run.R:
#   source(file.path(Sys.getenv("HYDROCLAW_SHARED"), "hydroclaw.R"))
#   f <- param("file", required = TRUE)
#   emit(type = "progress", message = "...")
#   complete(list(output_file = out, ...))

suppressWarnings(suppressPackageStartupMessages(library(jsonlite)))

emit <- function(...) {
  cat(toJSON(list(...), auto_unbox = TRUE, null = "null", na = "null", digits = NA), "\n", sep = "")
  flush(stdout())
}

fail <- function(message) {
  emit(type = "error", message = message)
  quit(status = 1, save = "no")
}

complete <- function(result) {
  result$type <- "complete"
  cat(toJSON(result, auto_unbox = TRUE, null = "null", na = "null", digits = NA), "\n", sep = "")
  flush(stdout())
}

# Read a param; JSON arrays/objects are parsed, numbers converted when `numeric = TRUE`.
param <- function(key, default = NULL, required = FALSE, numeric = FALSE) {
  raw <- Sys.getenv(paste0("SKILL_PARAM_", toupper(key)), unset = NA)
  if (is.na(raw) || raw == "") {
    if (required) fail(sprintf("Parameter '%s' is required", key))
    return(default)
  }
  if (grepl("^\\s*[\\[{]", raw)) return(fromJSON(raw))
  if (numeric) {
    v <- suppressWarnings(as.numeric(raw))
    if (is.na(v)) fail(sprintf("Parameter '%s' must be numeric, got '%s'", key, raw))
    return(v)
  }
  raw
}

# Read a date + value CSV, checking the columns exist. Returns a data.frame
# with Date `date` and numeric `value`, sorted, finite values only.
read_series <- function(path, date_col = "date", value_col, label = "input") {
  if (!file.exists(path)) fail(sprintf("%s file not found: %s", label, path))
  df <- utils::read.csv(path, stringsAsFactors = FALSE, check.names = FALSE)
  missing <- setdiff(c(date_col, value_col), names(df))
  if (length(missing)) {
    fail(sprintf("%s: column(s) %s not in %s; available: %s", label,
                 paste(missing, collapse = ", "), basename(path), paste(names(df), collapse = ", ")))
  }
  out <- data.frame(date = as.Date(substr(df[[date_col]], 1, 10)),
                    value = suppressWarnings(as.numeric(df[[value_col]])))
  out <- out[!is.na(out$date) & is.finite(out$value), ]
  out[order(out$date), ]
}

output_dir <- function(default = "Analysis/outputs") {
  d <- param("output_dir", default)
  dir.create(d, recursive = TRUE, showWarnings = FALSE)
  d
}

# For method scripts run by hydro-run-r: the `inputs` object and output paths.
inputs <- function() {
  raw <- Sys.getenv("HYDROCLAW_INPUTS", unset = Sys.getenv("SKILL_PARAM_INPUTS", unset = "{}"))
  if (raw == "") raw <- "{}"
  p <- fromJSON(raw, simplifyVector = TRUE)
  # A study scope gives bbox as {west, south, east, north}; method scripts read c(w, s, e, n).
  b <- p$bbox
  if (is.list(b) && !is.null(names(b))) {
    for (k in list(c("west", "south", "east", "north"), c("minx", "miny", "maxx", "maxy"), c("xmin", "ymin", "xmax", "ymax")))
      if (all(k %in% names(b))) { p$bbox <- as.numeric(unlist(b[k])); break }
    if (is.list(p$bbox)) fail("bbox must be c(west, south, east, north) or have west/south/east/north names")
  }
  p
}

out <- function(name) {
  d <- Sys.getenv("HYDROCLAW_OUTPUT_DIR", unset = "Analysis/outputs")
  dir.create(d, recursive = TRUE, showWarnings = FALSE)
  file.path(d, name)
}

# Display units of the study ("si" or "us"), as in _shared/units.py: compute
# in SI, convert what tables and figures show with show_units().
.UNITS <- list(length = c("m", "ft", 3.280839895), water_level = c("m", "ft", 3.280839895),
               discharge = c("m3/s", "ft3/s", 35.31466672), depth = c("mm", "in", 1 / 25.4), water_depth = c("m", "ft", 3.280839895),
               area = c("km2", "mi2", 0.386102159), velocity = c("m/s", "ft/s", 3.280839895))
display_units <- function() if (tolower(Sys.getenv("SKILL_PARAM_DISPLAY_UNITS", "si")) == "us") "us" else "si"
unit_of <- function(quantity) .UNITS[[quantity]][if (display_units() == "us") 2 else 1]
# si: the SI unit the values are in when it is not the quantity's own (area in "m2", depth in "m").
.SCALE <- c(mm = 1e-3, cm = 1e-2, m = 1, km = 1e3, m2 = 1, ha = 1e4, km2 = 1e6, m3 = 1, "m3/s" = 1, "mm/day" = 1e-3)
show_units <- function(values, quantity, si = NULL) {
  base <- .UNITS[[quantity]][1]
  if (!is.null(si) && si != base) {
    if (is.na(.SCALE[si]) || is.na(.SCALE[base])) stop(sprintf("cannot convert %s to %s for %s", si, base, quantity))
    values <- values * .SCALE[[si]] / .SCALE[[base]]
  }
  if (display_units() == "us") values * as.numeric(.UNITS[[quantity]][3]) else values
}


# Which numeric columns can hold a series' values: not year/date/id-like by name and not 0/1 flags (a peaks file has
# water_year and qualification flags beside flow_cfs). Unchanged when none remain.
value_columns <- function(names, d) {
  if (length(names) <= 1) return(names)
  meta <- grepl("(^|[_ ])(water_?year|year|yr|wy|month|day|doy|date|datetime|time|hour|minute|id|site|site_no|station|lat|lon|latitude|longitude|code|qualifier)$", names, ignore.case = TRUE)
  flag <- vapply(names, function(c) { v <- suppressWarnings(as.numeric(d[[c]])); v <- v[!is.na(v)]; length(v) > 0 && all(v %in% c(0, 1)) }, logical(1))
  keep <- names[!meta & !flag]
  if (length(keep) >= 1) keep else names
}
