suppressPackageStartupMessages(library(VulnToolkit))
p <- inputs()
station <- as.character(p$station)
product <- if (is.null(p$product)) "rlr.monthly" else p$product
if (!product %in% c("rlr.monthly", "rlr.annual")) fail(paste0("product must be rlr.monthly or rlr.annual; got ", product))
interval <- sub("rlr.", "", product, fixed=TRUE)
d <- tryCatch(VulnToolkit::psmsl(station=station, type="RLR", interval=interval),
              error=function(e) fail(paste0("PSMSL request failed for station ", station, ": ", conditionMessage(e))))
if (is.null(d) || nrow(d) == 0 || all(is.na(d$msl_mm))) fail(paste0("PSMSL returned no valid values for station ", station))
yr <- floor(d$year)
date <- if (interval == "monthly") sprintf("%04d-%02d-01", as.integer(yr), as.integer(floor((d$year - yr) * 12) + 1)) else sprintf("%04d-01-01", as.integer(yr))
result <- data.frame(date=date, decimal_year=d$year, msl_m=d$msl_mm / 1000,
                     missing_days=suppressWarnings(as.numeric(d$days_missing)), flag=trimws(as.character(d$flag)))
path <- out(paste0("psmsl_", gsub(".", "_", product, fixed=TRUE), "_", station, ".csv")); write.csv(result, path, row.names=FALSE)
valid <- result[!is.na(result$msl_m), ]
complete(list(output_file=path, station=station, name=trimws(as.character(d$site[1])), product=product, units="m above the station RLR datum",
              rows=nrow(result), valid_values=nrow(valid), start=valid$date[1], end=valid$date[nrow(valid)],
              source=paste0("https://psmsl.org/data/obtaining/", product, ".data/", station, ".rlrdata")))
