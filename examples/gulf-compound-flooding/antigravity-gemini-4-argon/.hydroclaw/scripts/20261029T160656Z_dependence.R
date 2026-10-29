library(evd)

inp <- inputs()
df <- read.csv(inp$file, stringsAsFactors = FALSE)
df <- df[!is.na(df$skew_surge_m) & !is.na(df$flow_cfs), ]
if (nrow(df) < 20) fail("Insufficient paired data for tail dependence")

data_mat <- cbind(df$skew_surge_m, df$flow_cfs)
cp <- chiplot(data_mat, qlim = c(0.8, 0.995), nq = 100, conf = 0.95, which = c(1, 2), ask = FALSE)

idx95 <- which.min(abs(cp$quantile - 0.95))
idx99 <- which.min(abs(cp$quantile - 0.99))

s95 <- quantile(df$skew_surge_m, 0.95, na.rm = TRUE)
f95 <- quantile(df$flow_cfs, 0.95, na.rm = TRUE)
s99 <- quantile(df$skew_surge_m, 0.99, na.rm = TRUE)
f99 <- quantile(df$flow_cfs, 0.99, na.rm = TRUE)

n_total <- nrow(df)
n_joint_95 <- sum(df$skew_surge_m > s95 & df$flow_cfs > f95)
n_joint_99 <- sum(df$skew_surge_m > s99 & df$flow_cfs > f99)

tau <- cor(df$skew_surge_m, df$flow_cfs, method = "kendall", use = "complete.obs")
rho <- cor(df$skew_surge_m, df$flow_cfs, method = "spearman", use = "complete.obs")

res <- data.frame(
  quantile = c(0.95, 0.99),
  chi = c(cp$chi[idx95, 2], cp$chi[idx99, 2]),
  chi_low = c(cp$chi[idx95, 1], cp$chi[idx99, 1]),
  chi_high = c(cp$chi[idx95, 3], cp$chi[idx99, 3]),
  chibar = c(cp$chibar[idx95, 2], cp$chibar[idx99, 2]),
  chibar_low = c(cp$chibar[idx95, 1], cp$chibar[idx99, 1]),
  chibar_high = c(cp$chibar[idx95, 3], cp$chibar[idx99, 3]),
  surge_threshold_m = as.numeric(c(s95, s99)),
  flow_threshold_cfs = as.numeric(c(f95, f99)),
  joint_exceedance_days = c(n_joint_95, n_joint_99),
  joint_exceedance_prob = c(n_joint_95 / n_total, n_joint_99 / n_total),
  expected_indep_days = c(n_total * 0.05 * 0.05, n_total * 0.01 * 0.01)
)

out_path <- out("dependence.csv")
write.csv(res, out_path, row.names = FALSE)

complete(list(
  output_file = out_path,
  chi_95 = as.numeric(cp$chi[idx95, 2]),
  chibar_95 = as.numeric(cp$chibar[idx95, 2]),
  chi_99 = as.numeric(cp$chi[idx99, 2]),
  chibar_99 = as.numeric(cp$chibar[idx99, 2]),
  joint_exceedance_days_95 = as.integer(n_joint_95),
  joint_exceedance_days_99 = as.integer(n_joint_99),
  kendall_tau = as.numeric(tau),
  spearman_rho = as.numeric(rho)
))

