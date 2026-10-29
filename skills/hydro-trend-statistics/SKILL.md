---
name: hydro-trend-statistics
description: Trend and change-point testing of hydroclimate series (Mann-Kendall variants, Sen slope, Pettitt, PELT, field significance); use for trend or shift questions.
---

# Trend and Change-Point Statistics

## Tools
- Monotonic trend: `trend.monotonic`. Validated skill `hydro-mann-kendall` (tie-corrected Mann–Kendall, Hamed–Rao modified MK, Sen slope per decade, Pettitt change point in one run). Packages via `run_method`: pymannkendall (`py-pymannkendall`), trend (`r-trend`), modifiedmk.
- Change points: `changepoint.single` (Pettitt, SNHT, Buishand), `changepoint.multiple` (PELT with changepoint or ruptures).
- Linear trend with autocorrelated errors: `trend.linear_ar`. Trends by quantile: `stats.quantile_regression`. Before/after comparison: `stats.two_sample`. Many sites or grid cells: `stats.field_significance`.
- Preparation: `transform.resample` (`hydro-resample`) to annual or seasonal values; `transform.deseasonalize` for monthly series.
- Sequence: `find_tools "trend"` → `plan_study` with `goal {capability: "trend.monotonic", variables: [...]}`; the planner also adds `trend.monotonic` and `changepoint.single` as stationarity checks for frequency, drought and model steps. Use `forEach` over sites or variables, then `stats.field_significance` on the p-values.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| Mann–Kendall + Sen slope (`trend.mann_kendall_sen`) | Annual series without serial correlation | Mann1945, Kendall1975, Sen1968 |
| Hamed–Rao modified MK (`trend.mk_hamed_rao`) | Lag autocorrelation present (default reported by `hydro-mann-kendall`) | HamedRao1998 |
| Trend-free pre-whitening (`trend.mk_prewhitened`) | Lag-1 autocorrelation dominates | Yue2002 |
| Seasonal Kendall (`trend.seasonal_kendall`) | Monthly or seasonal data; trend within each season | HirschSlack1984 |
| GLS with AR(1) errors (`trend.gls_ar1`) | Linear rate with a confidence interval (e.g. sea level); normal residuals | — (check `describe_capability`) |
| Pettitt (`changepoint.pettitt`) | One shift in median, date unknown | Pettitt1979 |
| SNHT / Buishand (`changepoint.snht`, `changepoint.buishand`) | Homogeneity of station records; shift near the ends (SNHT) | Alexandersson1986, Buishand1982 |
| PELT (`changepoint.pelt`) | Several shifts in mean or variance | Killick2012 |
| Quantile regression (`quantreg.koenker_bassett`) | Low or high tails change differently from the median | KoenkerBassett1978, Koenker2005 |
| FDR field significance (`fdr.wilks2016`) | Many simultaneous local tests | Wilks2016, BenjaminiHochberg1995 |

No tool yet: Livezey–Chen Monte Carlo field significance (`field.livezey_chen`). Follow step 4 of CLAUDE.md.

## Data and checks
- Input: `series<*,point>[var]` with a `date` column and one value column (`value_col` when there are several). Annual or coarser values for MK; `hydro-mann-kendall` flags sub-annual series and refuses very long ones (aggregate with `hydro-resample`, `target_freq: annual`).
- Length: at least 10 values (`min_length_10`); claim check `series_gt_20yr`. Trend detection power is low below about 20–30 years.
- Serial correlation: `stats.autocorrelation` (Ljung–Box, LjungBox1978) tests `independent`; claim check `autocorr_checked`. Missing data: `qaqc.completeness`.
- Homogeneity: a significant Pettitt or SNHT break in a station or product record may be an artifact (station move, instrument or product version change). Look up metadata before calling it climate signal.

## Reporting
- Per series: n, period, MK statistic (S, Z or tau), p-value for the test variant used, Sen slope in units per decade (`hydro-mann-kendall` gives no slope interval; `trend::sens.slope` through `run_method` returns one), change-point date with p-value.
- For many sites: count of significant sites before and after FDR, and a map or table of slopes.
- Name the variant (original, Hamed–Rao, pre-whitened, seasonal) and α; Methods text comes from the run record.

## Pitfalls
- Positive autocorrelation inflates MK significance; report the modified MK p-value when lag correlation exists.
- A trend over a period that contains a step change is not monotonic. Report both results and avoid a single slope across the break.
- Daily or monthly values carry seasonality; test annual aggregates or use the seasonal Kendall test.
- Short windows and window choice drive results; state the period and, if possible, test sensitivity to start and end years.
- Gridded products can carry breaks from input changes (e.g. AORC wind speed after January 2018). Mask or flag affected periods.
- Do not report "significant" without the p-value, α and the test variant.
