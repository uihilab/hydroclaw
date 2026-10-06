# hydro-run-r/run.R
# Runs an agent-written method script that calls an established R package
# (see compute/methods/catalog.json) with HydroClaw's private R library.
# The script is saved to .hydroclaw/scripts/ before it runs and gets
# inputs(), out(), emit(), complete() and fail() from _shared/hydroclaw.R.
#
# Params: script | script_file, name, inputs (JSON object), packages
# (CRAN names, installed on first use), method_id, output_dir

source(file.path(Sys.getenv("HYDROCLAW_SHARED"), "hydroclaw.R"))

name <- gsub("[^A-Za-z0-9_-]+", "_", param("name", "method"))
name <- substr(name, 1, 60)
script <- param("script")
script_file <- param("script_file")
if (is.null(script) && !is.null(script_file)) {
  if (!file.exists(script_file)) fail(sprintf("script_file not found: %s", script_file))
  script <- paste(readLines(script_file, warn = FALSE), collapse = "\n")
}
if (is.null(script) || !nzchar(trimws(script))) fail("Parameter 'script' (or 'script_file') is required")

packages <- unlist(param("packages", list()))
Sys.setenv(HYDROCLAW_INPUTS = Sys.getenv("SKILL_PARAM_INPUTS", unset = "{}"))
od <- param("output_dir", "")
Sys.setenv(HYDROCLAW_OUTPUT_DIR = if (nzchar(od)) od else file.path("Analysis/outputs", name))

stamp <- format(Sys.time(), "%Y%m%dT%H%M%SZ", tz = "UTC")
saved <- file.path(".hydroclaw", "scripts", sprintf("%s_%s.R", stamp, name))
dir.create(dirname(saved), recursive = TRUE, showWarnings = FALSE)
writeLines(script, saved, useBytes = TRUE)

versions <- setNames(lapply(packages, function(p) {
  v <- tryCatch(as.character(packageVersion(p)), error = function(e) NULL)
  if (is.null(v)) NA else v
}), packages)
emit(type = "start", message = sprintf("Running %s (%s)", name, if (length(packages)) paste(packages, collapse = ", ") else "base R"),
     script = saved)

base_complete <- complete
complete <- function(result = list()) {
  result$script <- saved
  result$packages <- versions
  result$method_id <- param("method_id")
  result$r_version <- R.version.string
  base_complete(result)
  quit(status = 0, save = "no")
}

env <- new.env(parent = globalenv())
res <- tryCatch({
  suppressWarnings(suppressPackageStartupMessages(eval(parse(text = script, keep.source = FALSE), envir = env)))
  NULL
}, error = function(e) conditionMessage(e))
if (!is.null(res)) fail(sprintf("R error: %s", res))
fail("Script finished without calling complete(list(...)) with its result")
