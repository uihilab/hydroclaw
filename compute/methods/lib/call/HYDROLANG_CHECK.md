# HydroLang functions checked against reference packages (2026-11-08)

Data: USGS 01646500 and 01668000 daily discharge 1991-2020, NASA POWER daily weather at
38.95N 77.13W. A HydroLang function gets a call spec in `index.calls.json` only after it
matches its reference here. None is used yet (see the last column).

| Function | Reference | Result |
|---|---|---|
| stats.mean, median, quantile | numpy | match |
| stats.stddev, variance | numpy | population (n) formulas, not sample (n-1) |
| stats.standardize | (x-mean)/sd | uses population sd |
| stats.skewness | scipy.stats.skew | matches neither biased nor bias-corrected (5-11% off) |
| stats.kurtosis | scipy.stats.kurtosis | matches neither convention (11-37% off) |
| stats.MK | pymannkendall.original_test | S, z, p match; no Sen slope |
| stats.autoCorrelation | statsmodels acf | match (lags 1, 12) |
| stats.partialAutoCorrelation | statsmodels pacf (Yule-Walker) | 0.8% off |
| stats.shapiroWilk | scipy.stats.shapiro | W 1.8% off; no p-value |
| stats.andersonDarling | scipy.stats.anderson | A2 4% off |
| stats.KS_computePValue | scipy.stats.ks_2samp | wrong (returns p=2, D=0) |
| stats.tTest | scipy.stats.ttest_ind | t uses population variances; matches neither pooled nor Welch |
| stats.mannWhitney | scipy.stats.mannwhitneyu | U match; p 4% off (no continuity correction) |
| stats.fTest | variance ratio | match |
| stats.correlation | scipy.stats.pearsonr | wrong (0.937 vs 0.900) |
| stats.efficiencies | hydroeval | NSE, r2 match; no KGE |
| stats.errorMetrics | numpy | RMSE, MAE, MAPE match |
| stats.seasonalDecompose | statsmodels seasonal_decompose | trend and seasonal match |
| stats.simpleMovingAverage | pandas rolling mean | match |
| stats.forwardFill | pandas ffill | match |
| stats.gapremoval (interpolate) | pandas interpolate | wrong values at the gaps |
| stats.bootstrap | scipy.stats.bootstrap | CI agrees within resampling noise |
| stats.fastFourier | numpy fft | crashes (tf is not defined) |
| hydro.spiCompute | climate_indices SPI (gamma) | wrong (correlation 0.06 with the reference; 2 values short) |
| hydro.ETHargreaves | pyet.hargreaves | crashes (getJulianDay is not defined) |
| hydro.ETThornthwaite | climate_indices eto_thornthwaite | wrong (values grow to 1e8) |
| hydro.muskingumCunge | textbook Muskingum routing | wrong (outflow 1.5 x inflow) |

None of the matching functions covers a graph method completely (Mann-Kendall lacks Sen's
slope, model skill lacks KGE, the decomposition is classical rather than STL/MSTL), so the
library uses the Python/R packages the graph names for now. The HydroLang caller
(`call.mjs`) is ready for functions once they are fixed and pass this check.
