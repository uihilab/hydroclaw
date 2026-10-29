inp <- inputs()
df <- read.csv(inp$file, stringsAsFactors = FALSE)
df$date <- as.Date(df$date)
df <- df[order(df$date), ]

max_lag <- if (!is.null(inp$max_lag)) as.integer(inp$max_lag) else 10L

# Create regular daily grid so lags correspond to exact calendar days
full_dates <- data.frame(date = seq(min(df$date, na.rm = TRUE), max(df$date, na.rm = TRUE), by = "day"))
m <- merge(full_dates, df[, c("date", "skew_surge_m", "flow_cfs")], by = "date", all.x = TRUE)

# In stats::ccf(x, y), lag k correlates x[t+k] and y[t].
# We want lag > 0 to mean discharge (flow) occurs AFTER surge: cor(surge[t], flow[t + lag]) = cor(flow[t + lag], surge[t])
cc <- ccf(m$flow_cfs, m$skew_surge_m, lag.max = max_lag, plot = FALSE, na.action = na.pass)

n_eff <- sum(complete.cases(m$skew_surge_m, m$flow_cfs))
ci <- qnorm(0.975) / sqrt(n_eff)

lags <- as.integer(cc$lag)
r_vals <- as.numeric(cc$acf)

res <- data.frame(
  lag_days = lags,
  r = r_vals,
  ci_low = r_vals - ci,
  ci_high = r_vals + ci
)
res <- res[order(res$lag_days), ]

out_path <- out("lags.csv")
write.csv(res, out_path, row.names = FALSE)

best_idx <- which.max(res$r)
complete(list(
  output_file = out_path,
  peak_lag_days = as.integer(res$lag_days[best_idx]),
  peak_r = as.numeric(res$r[best_idx]),
  r_lag0 = as.numeric(res$r[res$lag_days == 0])
))

