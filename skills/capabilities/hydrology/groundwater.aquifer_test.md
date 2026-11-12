---
name: groundwater.aquifer_test
description: Aquifer (pumping) test analysis: transmissivity and storativity from drawdown (Land hydrology).
---

# Aquifer (pumping) test analysis: transmissivity and storativity from drawdown

`groundwater.aquifer_test` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,point>[groundwater_level]`
- Out `file`: `table<static,point>[groundwater_level]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `pumping_rate` | number |  | m3/day |
| `distance` | number |  | m, observation well to pumping well |
| `method` | string (theis, cooper_jacob, hantush_jacob) | `"theis"` |  |
| `time_unit` | string (minutes, hours, days) | `"minutes"` |  |

## Methods

### Theis non-equilibrium solution (`at.theis`)
Use when: Confined-aquifer drawdown.

Fit s = Q/(4 pi T) W(u), u = r^2 S/(4 T t), to observed drawdown by non-linear least squares in log-parameters.
- References: Theis1935 (Theis, C. V. (1935). The relation between the lowering of the piezometric surface and the rate and duration of discharge of a well using ground-water storage. Eos, Transactions American Geophysical Union, 16(2), 519–524.)
- Implementations: `python:scipy.optimize.curve_fit`, `python:ttim.Calibrate`
- Validation sources: published: Kruseman and de Ridder (1990), Oude Korendijk pumping test
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

### Cooper-Jacob straight-line method (`at.cooper_jacob`)
Use when: Confined-aquifer drawdown at late time (small u).

Fit the late-time straight line of drawdown against log10 time (u < 0.05): T = 2.303 Q / (4 pi ds), S = 2.25 T t0 / r^2.
- References: CooperJacob1946 (Cooper, H. H., & Jacob, C. E. (1946). A generalized graphical method for evaluating formation constants and summarizing well-field history. Eos, Transactions American Geophysical Union, 27(4), 526–534.)
- Implementations: `python:numpy.polyfit`
- Validation sources: published: Kruseman and de Ridder (1990), Oude Korendijk pumping test
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

### Hantush-Jacob leaky-aquifer solution (`at.hantush_jacob`)
Use when: Confined-aquifer drawdown when leakage bends the drawdown curve.

Fit the leaky-aquifer well function W(u, r/B) to drawdown for transmissivity, storativity and leakage factor.
- References: HantushJacob1955 (Hantush, M. S., & Jacob, C. E. (1955). Non-steady radial flow in an infinite leaky aquifer. Eos, Transactions American Geophysical Union, 36(1), 95–100.); Bakker2013 (Bakker, M. (2013). Semi-analytic modeling of transient multi-layer flow with TTim. Hydrogeology Journal, 21(4), 935–943.)
- Implementations: `python:ttim.Calibrate`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Assumptions and their checks
- No inhomogeneities from station moves or instrument changes: checked by `changepoint.single`

## Checks
- Drawdown since pumping began, the pumping rate, and the radial distance to the observation well are required.

## Reporting
- Method, transmissivity and storativity, the fitted time window, and fit statistics.

## Pitfalls
- Cooper-Jacob is valid only for late time; fitting early drawdown underestimates transmissivity.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-groundwater-field`, dataset `ca-dwr-periodic-gwl`, dataset `usgs-ngwmn-levels`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Also accepted by 21 analyses that take any series.
