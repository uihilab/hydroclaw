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
  fromJSON(raw, simplifyVector = TRUE)
}

out <- function(name) {
  d <- Sys.getenv("HYDROCLAW_OUTPUT_DIR", unset = "Analysis/outputs")
  dir.create(d, recursive = TRUE, showWarnings = FALSE)
  file.path(d, name)
}
