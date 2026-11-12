---
name: uncertainty.monte_carlo
description: Monte Carlo sampling from a fitted model and propagation to summary intervals (Statistics).
---

# Monte Carlo sampling from a fitted model and propagation to summary intervals

`uncertainty.monte_carlo` · Statistics · Bootstrap and Monte Carlo uncertainty. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `model<static,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:ensemble`
- Out `summary`: `table<static,$s>[$v]:interval`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n` | integer | `10000` |  |
| `sampler` | string (random, latin_hypercube, sobol) | `"latin_hypercube"` |  |
| `size` | integer |  | Length of each synthetic sample |
| `alpha` | number | `0.05` |  |
| `seed` | integer |  |  |

## Methods

### Latin hypercube Monte Carlo propagation (`mc.latin_hypercube`)
Stratify each uncertain parameter's probability range into n equal intervals and draw one value per interval, pairing strata randomly across parameters; map through the fitted model's quantile functions, evaluate the output for each draw, and summarize it by quantiles.
- References: McKay1979 (McKay, M. D., Beckman, R. J., & Conover, W. J. (1979). A comparison of three methods for selecting values of input variables in the analysis of output from a computer code. Technometrics, 21(2), 239–245.)
- Implementations: `python:scipy.stats.qmc.LatinHypercube`, `r:lhs::randomLHS`
- Validation sources: check_values: Sample means and variances of known distributions converge to their analytical values
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Quasi-Monte Carlo propagation with scrambled Sobol sequences (`mc.sobol`)
Draw n (a power of two) points of a scrambled Sobol low-discrepancy sequence in the unit hypercube; map them through the parameters' quantile functions; evaluate and summarize the output as for simple Monte Carlo, with faster convergence of means.
- References: Sobol1967 (Sobol', I. M. (1967). On the distribution of points in a cube and the approximate evaluation of integrals. USSR Computational Mathematics and Mathematical Physics, 7(4), 86–112.)
- Implementations: `python:scipy.stats.qmc.Sobol`, `r:randtoolbox::sobol`
- Validation sources: check_values: Integration of test functions with known integrals (e.g. product of linear functions over the unit cube)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
