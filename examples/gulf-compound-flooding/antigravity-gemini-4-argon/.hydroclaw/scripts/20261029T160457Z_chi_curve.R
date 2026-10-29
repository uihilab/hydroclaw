library(evd)

inp <- inputs()
df <- read.csv(inp$file, stringsAsFactors = FALSE)
df <- df[!is.na(df$skew_surge_m) & !is.na(df$flow_cfs), ]
if (nrow(df) < 20) fail("Insufficient paired data for chi curve")

qs <- if (!is.null(inp$quantiles)) as.numeric(unlist(inp$quantiles)) else c(0.8, 0.85, 0.9, 0.925, 0.95, 0.97, 0.98, 0.99, 0.995)
conf <- if (!is.null(inp$confidence)) as.numeric(inp$confidence) else 0.95

data_mat <- cbind(df$skew_surge_m, df$flow_cfs)
cp <- chiplot(data_mat, qlim = c(min(qs), max(qs)), nq = 200, conf = conf, which = c(1, 2), ask = FALSE)

interp_col <- function(mat, col_idx) {
  approx(cp$quantile, mat[, col_idx], xout = qs, rule = 2)$y
}

res <- data.frame(
  u = qs,
  chi = interp_col(cp$chi, 2),
  chi_low = interp_col(cp$chi, 1),
  chi_high = interp_col(cp$chi, 3),
  chibar = interp_col(cp$chibar, 2),
  chibar_low = interp_col(cp$chibar, 1),
  chibar_high = interp_col(cp$chibar, 3)
)

out_path <- out("chi_curve.csv")
write.csv(res, out_path, row.names = FALSE)

idx95 <- which.min(abs(res$u - 0.95))
complete(list(
  output_file = out_path,
  chi_95 = res$chi[idx95],
  chibar_95 = res$chibar[idx95]
))

