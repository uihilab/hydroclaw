suppressMessages(library(rsoi))
p <- inputs()
index <- gsub("[-.]", "", tolower(if (is.null(p$index)) "" else p$index))
fns <- list(oni = c("download_oni", "ONI"), nino34 = c("download_oni", "dSST3.4"), roni = c("download_roni", "RONI"), pdo = c("download_pdo", "PDO"), nao = c("download_nao", "NAO"), ao = c("download_ao", "AO"))
if (!index %in% names(fns)) fail(paste0("rsoi serves ", paste(names(fns), collapse = ", "), "; use the pandas implementation for ", index))
x <- as.data.frame(get(fns[[index]][1])())
col <- fns[[index]][2]; if (!col %in% names(x)) col <- setdiff(names(x), c("Year", "Month", "Date", "phase", "Phase", "Season", "ONI_month_window"))[1]
date <- if ("Date" %in% names(x)) as.Date(x$Date) else if ("Season" %in% names(x)) as.Date(sprintf("%d-%02d-01", as.integer(x$Year), match(x$Season, c("DJF","JFM","FMA","MAM","AMJ","MJJ","JJA","JAS","ASO","SON","OND","NDJ")))) else as.Date(sprintf("%d-%02d-01", as.integer(x$Year), match(as.character(x$Month), month.abb)))
v <- suppressWarnings(as.numeric(x[[col]])); v[!is.finite(v) | abs(v) >= 99.9] <- NA
d <- data.frame(date = date, value = v)
ph <- intersect(c("phase", "Phase"), names(x)); if (length(ph)) d$phase <- as.character(x[[ph[1]]])
start <- if (is.null(p$start)) min(d$date) else as.Date(p$start); end <- if (is.null(p$end)) max(d$date) else as.Date(p$end)
d <- d[d$date >= as.Date(format(start, "%Y-%m-01")) & d$date <= end & !is.na(d$value), ]
d <- d[order(d$date), ]
if (!nrow(d)) fail(paste(index, "has no values in", start, "to", end))
path <- out(paste0(index, "_monthly.csv")); d$date <- format(d$date, "%Y-%m-%d"); write.csv(d, path, row.names = FALSE)
full <- seq(as.Date(d$date[1]), as.Date(d$date[nrow(d)]), by = "month")
units <- c(oni = "degC anomaly (3-month running mean of monthly Nino3.4 anomaly, centred)", nino34 = "degC anomaly (monthly)", roni = "degC anomaly (relative ONI, 3-month season dated at centre month)", pdo = "standardized index", nao = "standardized index", ao = "standardized index")
complete(list(output_file = path, index = index, rows = nrow(d), start = d$date[1], end = d$date[nrow(d)], requested_start = as.character(start), requested_end = as.character(end),
  missing_months = length(full) - nrow(d), units = unname(units[index]), source = paste0("rsoi::", fns[[index]][1], " (NOAA CPC/NCEI tables)")))
