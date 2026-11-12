---
name: stats.model_skill
description: Model skill of simulated against observed series (KGE, NSE, PBIAS) (Land hydrology).
---

# Model skill of simulated against observed series (KGE, NSE, PBIAS)

`stats.model_skill` · Land hydrology · Rainfall-runoff models, routing and model skill. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `simulated`: `series<$t,$s>[$v]:simulated`
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `metrics` | string[] | `["kge","nse","pbias"]` |  |
| `period` | string[] |  |  |

## Methods
NSE weights high flows; when low flows matter, use the KGE components or a log-flow metric.

### Kling-Gupta efficiency (`skill.kge`)
On common non-missing steps compute r (Pearson correlation), alpha (ratio of standard deviations) and beta (ratio of means); KGE = 1 - sqrt((r - 1)^2 + (alpha - 1)^2 + (beta - 1)^2).
- References: Gupta2009 ()
- Implementations: `r:hydroGOF::KGE`, `python:hydroeval.evaluator`
- Validation sources: cross_implementation: hydroGOF::KGE versus hydroeval kge
- Runs: package call `hydroGOF::KGE`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 observed vs area-scaled 01668000 monthly flow; NSE equals HydroLang and hydroeval (0.7926)

### Modified Kling-Gupta efficiency (KGE') (`skill.kge_prime`)
As KGE but with the variability term as the ratio of coefficients of variation, so that bias and variability errors are not cross-correlated.
- References: Kling2012 (Kling, H., Fuchs, M., & Paulin, M. (2012). Runoff conditions in the upper Danube basin under an ensemble of climate change scenarios. Journal of Hydrology, 424–425, 264–277.)
- Implementations: `r:hydroGOF::KGE`, `python:hydroeval.evaluator`
- Validation sources: cross_implementation: hydroGOF::KGE(method='2012') versus hydroeval kgeprime
- Runs: package call `hydroGOF::KGE`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 observed vs area-scaled 01668000 monthly flow; NSE equals HydroLang and hydroeval (0.7926)

### Nash-Sutcliffe efficiency (`skill.nse`)
NSE = 1 - sum of squared errors divided by the sum of squared deviations of observations from their mean, on common non-missing steps.
- References: NashSutcliffe1970 (Nash, J. E., & Sutcliffe, J. V. (1970). River flow forecasting through conceptual models part I — A discussion of principles. Journal of Hydrology, 10(3), 282–290.)
- Implementations: `r:hydroGOF::NSE`, `python:hydroeval.evaluator`
- Validation sources: cross_implementation: hydroGOF::NSE versus hydroeval nse
- Runs: package call `hydroGOF::NSE`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 observed vs area-scaled 01668000 monthly flow; NSE equals HydroLang and hydroeval (0.7926)

### Percent bias (`skill.pbias`)
PBIAS = 100 times the sum of (simulated - observed) divided by the sum of observed, on common non-missing steps; rated against the Moriasi et al. performance classes.
- References: Moriasi2007 (Moriasi, D. N., Arnold, J. G., Van Liew, M. W., Bingner, R. L., Harmel, R. D., & Veith, T. L. (2007). Model evaluation guidelines for systematic quantification of accuracy in watershed simulations. Transactions of the ASABE, 50(3), 885–900.)
- Implementations: `r:hydroGOF::pbias`, `python:hydroeval.evaluator`
- Validation sources: cross_implementation: hydroGOF::pbias versus hydroeval pbias (sign conventions checked)
- Runs: package call `hydroGOF::pbias`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 observed vs area-scaled 01668000 monthly flow; NSE equals HydroLang and hydroeval (0.7926)

## Not in the graph yet
- Log-flow metrics (e.g. NSE of log-transformed flows); the procedure proposed no method id.

## Reporting
- KGE with its components r, α and β, NSE and PBIAS for each period.
- A benchmark: mean flow gives NSE 0 and KGE about −0.41; seasonal climatology is stricter.

## Pitfalls
- NSE and KGE values are not comparable with each other; compare models on the same metric and period.
