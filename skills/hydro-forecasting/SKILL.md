---
name: hydro-forecasting
description: Rainfall-runoff simulation and forecasting (GR4J, HBV, LSTM, ARIMA, physics-informed ML) with calibration, validation and model skill metrics.
---

# Hydrological Modeling and Forecasting

## Tools
- Models: `model.rainfall_runoff` (airGR via catalog `r-airgr`: `rr.gr4j`, `rr.gr4j_cemaneige`; TUWmodel: `rr.hbv_tuw`; neuralhydrology: `rr.lstm`), `snow.melt_model` (CemaNeige), `groundwater.hydrograph_model` (pastas), `timeseries.arima` (statsmodels, forecast, pmdarima).
- Skill: `stats.model_skill` (KGE, KGE', NSE, PBIAS; `r-hydrogof`, `py-hydroeval`), `stats.probabilistic_skill` for ensembles, `uncertainty.monte_carlo` for parameter propagation.
- Inputs: `fetch.streamflow.daily` and `fetch.site.metadata` (`hydro-fetch-usgs`), `fetch.climate.daily` (`hydro-open-meteo-fetch`), `et.reference` or `et.reference.temperature` for ET0, `qaqc.streamflow`.
- Sequence: `find_tools "rainfall-runoff model"` → `plan_study` with `goal {capability: "model.rainfall_runoff", params: {model, calibration_period, validation_period, objective}}`; the planner adds the data, ET0 and skill steps → `run_plan`. No validated compute skill exists yet; plan steps run the package methods through `run_method` with the `method_id`.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| GR4J (`rr.gr4j`) | Daily lumped benchmark; four parameters; rain-dominated basins | Perrin2003, Coron2017 |
| GR4J + CemaNeige (`rr.gr4j_cemaneige`) | Snow-affected basins; needs temperature | Valery2014, Coron2017 |
| HBV-type TUWmodel (`rr.hbv_tuw`) | Snow and soil routines; global calibration by differential evolution | Parajka2007, Lindstrom1997 |
| LSTM across basins (`rr.lstm`) | Many basins with attributes (e.g. CAMELS); ungauged prediction | Kratzert2019, Kratzert2022, Addor2017 |
| ARIMA / SARIMA (`arima.ml`, `arima.auto`, `sarima.ml`) | Statistical forecast of one series; short leads; benchmark | Box2008, HyndmanKhandakar2008 |
| Pastas transfer-function noise (`gw.pastas_tfn`) | Groundwater heads from P and ET | Collenteur2019, VonAsmuth2002 |
| KGE, KGE', NSE, PBIAS | Deterministic skill; PBIAS rated with Moriasi classes | Gupta2009, Kling2012, NashSutcliffe1970, Moriasi2007 |
| CRPS, Brier, reliability | Ensemble or probabilistic forecasts | Hersbach2000, Brier1950, BrockerSmith2007 |

No tool yet: physics-informed or hybrid neural networks (water-balance penalty in the loss, mass-conserving LSTMs), SAC-SMA (`rr.sacsma`), SNOW-17 (`snow.snow17`), Muskingum and Muskingum–Cunge routing (`route.muskingum`, `route.muskingum_cunge`). For a published PIML code base, follow step 4 of CLAUDE.md: `register_source` → `retrieve_methods {capability}` → `register_skills` → `set_references` with the paper's reported KGE or NSE → `validate_skill`. Do not write the network in an ad-hoc script.

## Data and checks
- Forcing: daily precipitation and ET0 in mm d-1, temperature for snow models. Observed discharge is converted to mm d-1 with drainage area (`site` attributes required).
- Periods: at least one warm-up year (`warmup_years`), separate `calibration_period` and `validation_period`; for LSTMs, train, validation and test split in time and, for ungauged claims, by basin.
- Diagnostics: `complete` → `qaqc.completeness`; `stationary` → `trend.monotonic`, `changepoint.single`. ARIMA residuals: `stats.autocorrelation` (Ljung–Box) and `stats.normality`.
- PIML water-balance losses need P, actual ET and storage change in consistent units; reference ET is not actual ET, so P − ET0 − Q does not close.

## Reporting
- Skill table per period (calibration, validation, test): KGE with r, α and β, NSE, PBIAS, and a benchmark (mean flow gives NSE 0 and KGE about −0.41; seasonal climatology is stricter).
- Calibrated parameters with the objective and algorithm; ensemble spread or parameter intervals when sampled.
- Figures: observed and simulated hydrographs for the validation period, flow-duration curves of both, and lead-time skill for forecasts.
- Methods text comes from the run record.

## Pitfalls
- Simulation with observed forcing is not a forecast; a forecast uses forcing available at issue time. Say which one was run.
- Leakage: normalization statistics, gap filling or feature selection computed on the full record inflate test skill. Fit them on the training period only.
- NSE weights high flows; use KGE components or log-flow metrics when low flows matter.
- Several parameter sets reach the same KGE (equifinality); report parameter uncertainty, not one set as truth.
- Parameters calibrated in wet years may fail in dry years; test on a contrasting validation period.
- NSE and KGE values are not comparable with each other; compare models on the same metric and period.
