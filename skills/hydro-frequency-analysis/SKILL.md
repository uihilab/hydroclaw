---
name: hydro-frequency-analysis
description: Flood, low-flow and rainfall frequency analysis (LP3 Bulletin 17B, GEV and L-moments, peaks over threshold, IDF); use for return levels and design values.
---

# Frequency Analysis

## Tools
- Flood frequency from annual peaks: `frequency.flood.annual`. Validated skills `hydro-flood-frequency` (LP3, method of moments on log10, Bulletin 17B limits) and `hydro-r-lmom-ffa` (GEV, GLO, GNO, PE3 or LP3 by L-moments with lmomco). Recipe `flood-frequency` adds `fetch.streamflow.peaks`, `trend.monotonic`, `figure.frequency` (`hydro-plot-frequency`) and `figure.timeseries`.
- Any variable (sea level, rainfall, temperature): `transform.block_maxima` → `extremes.block_maxima.return_levels`; or `transform.peaks_over_threshold` → `extremes.pot.return_levels`, with `extremes.threshold_selection` first.
- Rainfall IDF: `precip.annual_maxima.durations` → `precip.idf`. Low flows (7Q10, 30Q5): `lowflow.statistics`. Low outliers: `frequency.flood.low_outliers`. Non-stationary: `extremes.nonstationary`, `frequency.flood.nonstationary`. Regional: `frequency.regional.heterogeneity` → `frequency.regional.growth_curve`; ungaged sites: `frequency.flood.regression`.
- Sequence: `find_tools "flood frequency"` → `plan_study` with `recipe_id: "flood-frequency"` or `goal {capability: "frequency.flood.annual"}` → confirm → `run_plan`. Swap the method with `overrides`. Methods without a validated skill (e.g. `gev.mle_profile` with extRemes) run through `hydro run_method` with that `method_id`; `hydro describe_capability` lists packages and references.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| LP3, moments on log10, B17B (`ffa.lp3_b17b`) | US gaged floods; weight station skew with a regional skew (`regional_skew`, `regional_skew_mse`) | IACWD1982, GrubbsBeck1972 |
| LP3 by EMA, B17C (`ffa.b17c_ema`) | Historical floods, perception thresholds, censored low floods | England2019, Cohn1997, Cohn2013 |
| GEV/GLO/GNO/PE3 by L-moments (`ffa.lmoments`, `gev.lmoments`) | Short or skewed records; non-US practice; regional work | Hosking1990, HoskingWallis1997 |
| GEV by MLE, profile intervals (`gev.mle_profile`) | Block maxima with n ≥ 20; asymmetric intervals needed | Coles2001, GillelandKatz2016 |
| GEV by GMLE (`gev.gmle`) | Short records where the MLE shape is unstable | MartinsStedinger2000 |
| GPD or point process over threshold (`gpd.mle`, `pp.mle`) | More events than annual maxima carry; sub-annual extremes | DavisonSmith1990, Coles2001, Katz2002 |
| Non-stationary GEV (`gev.nonstationary_mle`) | Trend or covariate dependence detected | Coles2001, Katz2002 |
| IDF (`idf.at_site_gev`, `idf.regional_lmom`, `idf.duration_dependent_gev`) | Rainfall depth per duration and return period | Hosking1990, HoskingWallis1997, Koutsoyiannis1998 |
| n-day low flow (`lowflow.lp3_nday` fasstr, `lowflow.lmom_weibull` lfstat) | 7Q10 and similar design low flows | Hosking1990 (L-moment variant) |

No tool yet: B17C EMA (`ffa.b17c_ema`, only the MGB test `ffa.mgbt` runs through MGBT), region-of-influence pooling (`rfa.region_of_influence`), design-life risk (`nsffa.design_life_risk`). Follow step 4 of CLAUDE.md.

## Data and checks
- Input: annual maxima `series<annual,point>[discharge]:block_max` (canonical unit m3 s-1). The skills read the column `flow_cfs` by default; set `flow_col` and state the units, since quantiles come out in input units. Water year Oct–Sep; daily input is reduced to water-year maxima from years with ≥ 330 days.
- Record length: at least 10 peaks for LP3 (`min_length_10`), 20 for GEV (`min_length_20`), 30 for non-stationary fits.
- The planner adds the assumption diagnostics: `stationary` → `trend.monotonic`, `changepoint.single`; `independent` → `stats.autocorrelation`; `fitted_distribution` → `stats.goodness_of_fit` (Anderson–Darling, AndersonDarling1954); `positive_values` → `qaqc.range`; `regional_homogeneity` → `frequency.regional.heterogeneity`.
- Claim checks: `at_least_10_peaks`, `record_gt_30yr`, `distribution_fit_pass`, `no_low_outliers` (hydro-flood-frequency); `lkurtosis_fit_pass` (hydro-r-lmom-ffa).

## Reporting
- Table: return period, annual exceedance probability, quantile and confidence limits (default 90 %), from the skill's output table.
- Fitted parameters (log10 mean, standard deviation and skew, or L-moments and GEV location, scale and shape), record length and period, low outliers flagged, goodness-of-fit p-value, and the trend and change-point results that support stationarity.
- Figure: frequency curve with confidence band and Weibull plotting positions.
- Methods text comes from the run record; cite the run (`.hydroclaw/runs/…`) for every number.

## Pitfalls
- Daily-mean maxima are not instantaneous peaks and underestimate floods, most in small basins. Use the USGS peak file (`fetch.streamflow.peaks`) for flood quantiles.
- GEV shape signs differ: scipy `genextreme` and Hosking use k = −ξ relative to Coles. Convert before comparing with published values.
- `hydro-flood-frequency` reports Grubbs–Beck low outliers but does not censor them; with zero flows or many small peaks use the MGB test and say so.
- Quantiles beyond about twice the record length depend mostly on the shape or skew; always show intervals.
- Regulation, urbanization and step changes violate stationarity. Read the diagnostic results before reporting a return level.
- Fixed-interval rainfall maxima (clock hours, observation days) underestimate sliding-window maxima; use `amax.sliding_window` where the record allows.
