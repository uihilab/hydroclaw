# HydroClaw generic method caller (R). Same spec as call.py: one function of an
# established package ("pkg::fn"), the step's inputs mapped onto its arguments,
# one call, the result written. Refs: $values:<key>[:<column>] (numeric vector,
# gaps dropped), $series:<key>[:<column>] (numeric vector, gaps kept), $frame:<key>,
# $dates:<key>, $ts:<key>[:<column>] (monthly ts starting at the first date),
# $param:<name> (left out when not given). Named args go in "kwargs".
SPEC <- jsonlite::fromJSON("{\"function\":\"fasstr::calc_annual_flow_timing\",\"kwargs\":{\"data\":\"$frame:file\",\"dates\":\"$datecol:file\",\"values\":\"$colname:file\",\"water_year_start\":\"$param:year_start_month\",\"percent_total\":\"$param:percent_volume\"},\"result\":\"frame\",\"name\":\"flow_timing\"}", simplifyVector = FALSE)
p <- inputs()
# Step parameters the spec never reads are reported with the result, not dropped silently.
.spec_json <- as.character(jsonlite::toJSON(SPEC, auto_unbox = TRUE))
.refs <- regmatches(.spec_json, gregexpr('\\$[A-Za-z_]+:[^"]+', .spec_json))[[1]]
.named <- unique(unlist(strsplit(sub('^\\$\\w+:', '', .refs), '[:@&]')))
IGNORED <- setdiff(names(p), c(.named, 'column', 'split_date'))
IGNORED <- IGNORED[!grepl('_column$', IGNORED)]
.complete <- complete
complete <- function(result) .complete(if (length(IGNORED)) c(result, list(ignored_params = IGNORED)) else result)
.tables <- list()

tbl <- function(key) {
  if (is.null(.tables[[key]])) {
    path <- p[[key]]
    if (is.null(path) || !nzchar(path)) fail(sprintf("input '%s' is missing; this method reads it", key))
    d <- tryCatch(utils::read.csv(path, check.names = FALSE), error = function(e) fail(sprintf("cannot read input '%s' (%s): %s", key, path, conditionMessage(e))))
    dc <- names(d)[tolower(names(d)) %in% c("date", "datetime", "time", "timestamp")][1]
    if (!is.na(dc)) { d[[dc]] <- as.Date(substr(as.character(d[[dc]]), 1, 10)); d <- d[order(d[[dc]]), ]; attr(d, "date_col") <- dc }
    .tables[[key]] <<- d
  }
  .tables[[key]]
}

col_of <- function(key, col = "") {
  d <- tbl(key)
  if (!nzchar(col)) col <- if (!is.null(p[[paste0(key, "_column")]])) p[[paste0(key, "_column")]] else if (!is.null(p$column)) p$column else ""
  if (nzchar(col) && !col %in% names(d)) {
    # files name columns with a unit suffix (skew_surge_m for skew_surge)
    cand <- names(d)[startsWith(names(d), paste0(col, "_"))]
    if (length(cand) == 1) col <- cand
  }
  if (nzchar(col)) {
    if (!col %in% names(d)) fail(sprintf("input '%s' has no column '%s' (columns: %s)", key, col, paste(names(d), collapse = ", ")))
    return(list(v = suppressWarnings(as.numeric(d[[col]])), name = col))
  }
  num <- names(d)[vapply(d, is.numeric, logical(1))]
  if (length(num) > 1) {
    # a file named for its variable (skew_surge.csv) holds it in that column (skew_surge_m)
    stem <- tools::file_path_sans_ext(basename(as.character(p[[key]])))
    named <- num[num == stem | startsWith(num, paste0(stem, "_"))]
    if (length(named) == 1) return(list(v = d[[named]], name = named))
  }
  if (length(num) != 1) fail(sprintf("input '%s' has %d numeric columns (%s); give the column to use as '%s_column'", key, length(num), paste(num, collapse = ", "), key))
  list(v = d[[num]], name = num)
}

# Start (year, month) of a monthly ts; fails unless the table has dates about a month apart.
monthly_start <- function(d, key) {
  dc <- attr(d, "date_col")
  if (is.null(dc)) fail(sprintf("input '%s' has no date column; this method needs monthly values with dates", key))
  dd <- d[[dc]]
  if (length(dd) > 2) {
    step <- stats::median(as.numeric(diff(dd)), na.rm = TRUE)
    if (is.na(step) || step < 27 || step > 32) fail(sprintf("input '%s' is not monthly (median step %.1f days); aggregate it to months first", key, step))
  }
  c(as.integer(format(dd[1], "%Y")), as.integer(format(dd[1], "%m")))
}

MISSING <- structure(list(), class = "hc_missing")
STATE <- new.env()
resolve <- function(ref) {
  if (is.list(ref)) {
    # a literal JSON array of numbers or strings becomes a vector
    if (is.null(names(ref)) && length(ref) && all(vapply(ref, function(x) is.atomic(x) && length(x) == 1 && !(is.character(x) && startsWith(x, "$")), logical(1)))) return(unlist(ref))
    r <- lapply(ref, resolve); return(r[!vapply(r, inherits, logical(1), "hc_missing")])
  }
  if (!is.character(ref) || length(ref) != 1 || !startsWith(ref, "$")) return(ref)
  if (ref == "$prev") return(STATE$prev)
  if (ref == "$each") return(STATE$each)
  bits <- strsplit(substring(ref, 2), ":", fixed = TRUE)[[1]]
  kind <- bits[1]; key <- bits[2]; col <- if (length(bits) > 2) bits[3] else ""
  if (kind == "param") return(if (is.null(p[[key]])) MISSING else p[[key]])
  if (kind == "prob") return(if (is.null(p[[key]])) MISSING else 1 - 1 / as.numeric(unlist(p[[key]])))
  if (kind == "exceed") return(if (is.null(p[[key]])) MISSING else 1 / as.numeric(unlist(p[[key]])))
  if (kind == "conf") return(if (is.null(p[[key]])) MISSING else 1 - as.numeric(p[[key]]))
  if (kind == "frame") return(tbl(key))
  if (kind == "datecol") return(attr(tbl(key), "date_col"))
  if (kind == "colname") return(col_of(key, col)$name)
  if (kind == "tsdiff") {   # monthly ts of column a minus column b (e.g. precipitation - PET for SPEI)
    d <- tbl(key); b <- if (length(bits) > 3) bits[4] else fail("tsdiff needs two columns")
    v <- col_of(key, col)$v - col_of(key, b)$v
    return(stats::ts(v, start = monthly_start(d, key), frequency = 12))
  }
  if (kind == "dates") { d <- tbl(key); return(d[[attr(d, "date_col")]]) }
  other <- ""
  if (grepl("@", key, fixed = TRUE)) { kk <- strsplit(key, "@", fixed = TRUE)[[1]]; key <- kk[1]; other <- kk[2] }
  s <- col_of(key, col)
  if (nzchar(other)) {
    # only dates where both inputs have values
    d1 <- tbl(key); d2 <- tbl(other); o <- col_of(other)
    a <- data.frame(date = d1[[attr(d1, "date_col")]], v = s$v); b <- data.frame(date = d2[[attr(d2, "date_col")]], w = o$v)
    m <- merge(a, b, by = "date"); m <- m[is.finite(m$v) & is.finite(m$w), ]
    if (nrow(m) < 3) fail(sprintf("inputs '%s' and '%s' share fewer than 3 dates with values", key, other))
    s$v <- m$v
  }
  if (kind %in% c("before", "after")) {
    if (is.null(p$split_date)) fail("this method compares two periods; give 'split_date' or a second input")
    d <- tbl(key); dd <- d[[attr(d, "date_col")]]; cut <- as.Date(p$split_date)
    v <- if (kind == "before") s$v[dd < cut] else s$v[dd >= cut]
    return(v[is.finite(v)])
  }
  if (kind == "series") return(s$v)
  if (kind == "values") { v <- s$v[is.finite(s$v)]; if (!length(v)) fail(sprintf("input '%s' has no values", key)); return(v) }
  if (kind == "ts") { d <- tbl(key)
    return(stats::ts(s$v, start = monthly_start(d, key), frequency = 12)) }
  fail(sprintf("unknown reference %s", ref))
}

fn_of <- function(name) {
  b <- strsplit(name, "::", fixed = TRUE)[[1]]
  if (length(b) != 2) fail(sprintf("function must be pkg::fn, got %s", name))
  if (!requireNamespace(b[1], quietly = TRUE)) fail(sprintf("R package %s is not installed", b[1]))
  getExportedValue(b[1], b[2])
}

flat <- function(x) {
  if (inherits(x, "htest")) x <- unclass(x)
  if (is.atomic(x) && !is.null(names(x))) return(as.list(x))
  if (is.list(x)) {
    keep <- x[vapply(x, function(v) (is.atomic(v) && length(v) <= 50) || is.list(v), logical(1))]
    return(lapply(keep, function(v) if (is.list(v)) flat(v) else if (length(v) > 1 && !is.null(names(v))) as.list(v) else v))
  }
  x
}

fn <- fn_of(SPEC[["function"]])
run_once <- function() {
  a <- resolve(SPEC$args %||% list()); k <- resolve(SPEC$kwargs %||% list())
  res <- tryCatch(do.call(fn, c(a, k)), error = function(e) fail(sprintf("%s failed: %s", SPEC[["function"]], conditionMessage(e))))
  # "then": further calls on the result, with "$prev" standing for it ({"attr": name} takes a list element).
  for (step in SPEC$then %||% list()) {
    STATE$prev <- res
    what <- step[["function"]] %||% step$attr
    res <- tryCatch({
      if (!is.null(step$attr)) res[[step$attr]]
      else do.call(fn_of(step[["function"]]), c(resolve(step$args %||% list()), resolve(step$kwargs %||% list())))
    }, error = function(e) fail(sprintf("%s failed: %s", what, conditionMessage(e))))
  }
  res
}
name <- if (is.null(SPEC$name)) "result" else SPEC$name
kind <- if (is.null(SPEC$result)) "record" else SPEC$result
# "each": run once per value of a list parameter (e.g. SPI scales), "$each" standing for the value;
# a series result gets one column per value.
each <- if (is.null(SPEC$each)) NULL else resolve(SPEC$each)
if (inherits(each, "hc_missing")) fail(sprintf("this method runs once per value of '%s', which the step does not give", sub("^\\$param:", "", SPEC$each)))
if (is.null(each)) res <- run_once() else {
  res <- lapply(each, function(v) { STATE$each <- v; run_once() }); names(res) <- paste0(name, "_", each)
}

if (kind == "series") {
  ref <- Filter(function(r) is.character(r) && grepl("^\\$(values|series|ts|tsdiff):", r), SPEC$args)[[1]]
  bits <- strsplit(ref, ":", fixed = TRUE)[[1]]; key <- strsplit(bits[2], "@", fixed = TRUE)[[1]][1]
  d <- tbl(key); s <- col_of(key, if (length(bits) > 2) bits[3] else "")
  cols <- if (is.null(each)) setNames(list(as.numeric(res)), name) else lapply(res, as.numeric)
  n1 <- length(cols[[1]])
  keep <- if (n1 == sum(is.finite(s$v)) && n1 != length(s$v)) is.finite(s$v) else rep(TRUE, length(s$v))
  if (any(vapply(cols, length, integer(1)) != sum(keep))) fail(sprintf("%s returned %d values for %d inputs", SPEC[["function"]], n1, sum(keep)))
  frame <- data.frame(d[keep, attr(d, "date_col"), drop = FALSE], s$v[keep], as.data.frame(cols, check.names = FALSE), check.names = FALSE)
  names(frame)[2] <- s$name
  path <- out(paste0(name, ".csv")); utils::write.csv(frame, path, row.names = FALSE)
  complete(list(output_file = path, rows = nrow(frame), `function` = SPEC[["function"]]))
} else if (kind == "frame") {
  frame <- if (!is.null(each)) do.call(rbind, lapply(res, function(r) as.data.frame(matrix(as.numeric(r), nrow = 1))))
    else if (is.atomic(res) && is.null(dim(res))) data.frame(setNames(list(res), name))
    else if (is.matrix(res)) {
      m <- as.data.frame(matrix(as.numeric(res), nrow = nrow(res), dimnames = list(NULL, colnames(res))))
      if (!is.null(rownames(res)) && is.null(SPEC$index_from)) cbind(row = rownames(res), m) else m
    }
    else as.data.frame(res)
  if (!is.null(SPEC$columns) && ncol(frame) == length(SPEC$columns)) names(frame) <- unlist(SPEC$columns)
  if (!is.null(SPEC$index_from)) {
    idx <- resolve(SPEC$index_from)
    if (!inherits(idx, "hc_missing") && length(idx) == nrow(frame))
      frame <- cbind(setNames(data.frame(idx), tail(strsplit(SPEC$index_from, ":", fixed = TRUE)[[1]], 1)), frame)
  }
  path <- out(paste0(name, ".csv")); utils::write.csv(frame, path, row.names = FALSE)
  complete(list(output_file = path, rows = nrow(frame), `function` = SPEC[["function"]]))
} else {
  rec <- flat(res)
  if (!is.null(SPEC$fields)) rec <- lapply(SPEC$fields, function(path) { o <- rec; for (a in strsplit(path, ".", fixed = TRUE)[[1]]) o <- if (grepl("^[0-9]+$", a)) o[[as.integer(a) + 1]] else o[[a]]; o })
  if (!is.list(rec)) rec <- setNames(list(rec), name)
  path <- out(paste0(name, ".json"))
  writeLines(jsonlite::toJSON(rec, auto_unbox = TRUE, digits = NA, null = "null", na = "null", pretty = TRUE), path)
  scal <- rec[vapply(rec, function(v) is.atomic(v) && length(v) == 1, logical(1))]
  complete(c(scal, list(output_file = path, `function` = SPEC[["function"]])))
}

