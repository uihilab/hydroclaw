---
name: hydro-bias-correction
description: Use when climate-model, reanalysis, or satellite series must be bias-adjusted against observations; covers method choice, training period, and evaluation.
---

# Bias adjustment and statistical downscaling

## Tools
- Capability `downscale.bias_adjust`. Inputs: `file` (series to adjust, `:simulated`), `obs` (observations), `hist` (the simulation over the training period). Params: `kind` (`additive` | `multiplicative`), `group` (`time` | `time.month` | `time.season` | `time.dayofyear`), `nquantiles` (default 50), `train_start`, `train_end`.
- No validated compute skill yet. The planner runs a method's package implementation (`xsdba`, `ibicus`, `qmap`, `MBC`) through `run_method`, recorded under `.hydroclaw/runs/`.
- Sequence: `hydro describe_capability downscale.bias_adjust` → `plan_study` with goal `downscale.bias_adjust` and `overrides` to pick the method → `run_plan`. Assumption checks are added automatically.
- For a product evaluated against gauges over one period (satellite or reanalysis), pass the same product as `file` and `hist`.

## Choosing a method
| Method id | When to use | References |
|---|---|---|
| `bc.linear_scaling` | Short records; mean bias only; transparent baseline | Teutschbein2012, Spuler2024 |
| `bc.delta_change` | Scenario studies that keep the observed variability | Teutschbein2012, Spuler2024 |
| `bc.eqm` | Full distribution correction in a stationary setting | Gudmundsson2012, Maraun2016 |
| `bc.qdm` | Projections; preserves the model's change in each quantile | Cannon2015 |
| `bc.dqm` | Projections; preserves the model's mean trend | Cannon2015 |
| `bc.isimip3basd` | Daily precipitation with dry days and bounded variables | Lange2019, Spuler2024 |
| `bc.mbcn` | Several variables whose joint behaviour matters (P and T for SPEI, ET0 inputs) | Cannon2018 |
| `bc.bcsd`, `bc.loca` | Spatial downscaling; no implementation yet (holes) | Wood2004, Pierce2014 |

Use `kind: multiplicative` for precipitation and other non-negative amounts; `additive` for temperature.

## Data and checks
- Observations and simulation share variable, units, time step, calendar, and grid or point (regrid first with `transform.regrid`; see `hydro-spatial`).
- Training period: 30 years is standard (`min_length_30`, checked by `qaqc.completeness`). With a short overlap, use `bc.linear_scaling` and report the training length.
- `stationary_bias` (bias equal in training and application periods) is tested by `eval.product.continuous`. Use a split sample: train on part of the overlap (`train_start`, `train_end`), adjust the held-out years, and compare raw and adjusted errors with `eval.product.continuous` (`eval.error_stats`, `eval.kge`).
- Precipitation: also check wet-day frequency on held-out years with `eval.product.categorical`.

## Reporting
- Method id, package and version, `kind`, `group`, `nquantiles`, training and application periods.
- Held-out bias, RMSE, and KGE before and after adjustment, per season or month when grouped.
- Methods text comes from the run record; cite the method's references above.

## Pitfalls
- Adjusted output is only as good as the training overlap. If held-out errors do not drop, report that and do not use the adjusted series.
- EQM can change the model's climate-change signal; use QDM or DQM for projections (Cannon2015, Maraun2016).
- Univariate adjustment breaks relationships between variables; use `bc.mbcn` when indices combine variables.
- Quantile mapping a grid cell to a station inflates variance and cannot add missing spatial detail (Maraun2016). State the scale gap.
- Values outside the training range are extrapolated; inspect the upper tail of adjusted precipitation.

No tool yet: local intensity scaling (LOCI) and leave-one-year-out cross-validation as a single step. Follow step 4 of CLAUDE.md (`register_source` or `run_method`) rather than writing them by hand.
