suppressMessages(library(rATTAINS))
p <- inputs()
# ATTAINS (api.epa.gov/attains) needs an api.data.gov key; rATTAINS reads it from RATTAINS_TOKEN
key <- Sys.getenv("RATTAINS_TOKEN")
if (!nzchar(key)) key <- Sys.getenv("DATA_GOV_API_KEY")
if (!nzchar(key)) fail("ATTAINS needs an api.data.gov API key: set RATTAINS_TOKEN (or DATA_GOV_API_KEY) in the environment; sign up at https://api.data.gov/signup/")
Sys.setenv(RATTAINS_TOKEN = key)
`%||%` <- function(a, b) if (is.null(a)) b else a
chr <- function(v) if (is.null(v) || identical(v, "")) NULL else as.character(unlist(v))
state <- chr(p$state); org <- chr(p$organization); huc <- chr(p$huc); au <- chr(p$assessment_unit); cycle <- chr(p$cycle)
service <- if (!is.null(p$service)) as.character(p$service) else if (!is.null(huc) && is.null(c(state, org, au))) "huc12summary" else "assessments"
# One row per assessment unit x use x cause, from the raw assessments JSON
flatten <- function(json) {
  x <- jsonlite::fromJSON(json, simplifyVector = FALSE)
  rows <- list()
  for (it in x$items) for (a in it$assessments) {
    causes <- Filter(function(q) identical(q$parameterStatusName, "Cause"), a$parameters)
    uses <- a$useAttainments
    if (!length(uses)) uses <- list(list(useName = NA))
    for (u in uses) {
      cu <- Filter(function(q) any(vapply(q$associatedUses, function(s) identical(s$associatedUseName, u$useName), TRUE)), causes)
      base <- list(organization = it$organizationIdentifier %||% NA, cycle = it$reportingCycleText %||% NA,
        assessment_unit = a$assessmentUnitIdentifier %||% NA, ir_category = a$epaIRCategory %||% NA,
        use = u$useName %||% NA, use_attainment = u$useAttainmentCodeName %||% u$useAttainmentCode %||% NA)
      if (!length(cu)) rows[[length(rows) + 1]] <- c(base, cause = NA, cause_status = NA, cause_group = NA)
      for (q in cu) rows[[length(rows) + 1]] <- c(base, cause = q$parameterName %||% NA, cause_status = q$parameterStatusName %||% NA,
        cause_group = q$parameterGroupName %||% NA)
    }
  }
  if (!length(rows)) return(NULL)
  do.call(rbind, lapply(rows, function(r) as.data.frame(lapply(r, function(v) if (is.null(v)) NA else v), stringsAsFactors = FALSE)))
}
if (service == "huc12summary") {
  if (is.null(huc)) fail("huc12summary needs a HUC-12 in huc")
  hs <- jsonlite::fromJSON(huc12_summary(huc = huc, tidy = FALSE), simplifyVector = FALSE)
  au <- unique(unlist(lapply(hs$items, function(it) lapply(it$assessmentUnits, function(a) a$assessmentUnitId))))
  if (!length(au)) fail(paste("ATTAINS lists no assessment units in HUC-12", huc))
  fn <- "rATTAINS::huc12_summary + rATTAINS::assessments"
} else if (service == "assessments") {
  if (is.null(c(state, org, au))) fail("assessments needs state, organization or assessment_unit")
  fn <- "rATTAINS::assessments"
} else fail(paste("service", service, "is not provided by this script (assessments or huc12summary)"))
json <- assessments(assessment_unit_id = if (length(au)) paste(au, collapse = ",") else NULL, state_code = state,
  organization_id = org, reporting_cycle = cycle, tidy = FALSE)
if (is.null(json)) fail("ATTAINS returned no response (connectivity or key)")
res <- flatten(json)
if (is.null(res) || !nrow(res)) fail("ATTAINS returned no assessments for the request")
if (!is.null(huc)) res$huc12 <- huc
path <- out("attains_assessments.csv"); write.csv(res, path, row.names = FALSE)
complete(list(output_file = path, service = service, rows = nrow(res), assessment_units = length(unique(res$assessment_unit)),
  impaired_rows = sum(!is.na(res$cause)), cycles = unique(na.omit(res$cycle)), state = state, organization = org, huc = huc,
  source = paste0("EPA ATTAINS (", fn, ")")))
