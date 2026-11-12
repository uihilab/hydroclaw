---
name: waterquality.criteria_exceedance
description: Exceedance of a water-quality criterion (magnitude, averaging duration, allowed frequency) (Water quality).
---

# Exceedance of a water-quality criterion (magnitude, averaging duration, allowed frequency)

`waterquality.criteria_exceedance` · Water quality · Exceedance of water-quality criteria. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:counts`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `criterion` | number |  |  |
| `direction` | string (above, below) | `"above"` | 'below' for minimum criteria such as dissolved oxygen |
| `averaging_period` | string |  | e.g. '1h', '4D', '30D'; for 7DADM aggregate daily maxima first with transform.resample(agg=max) |
| `allowed_exceedance_fraction` | number | `0.1` |  |
| `allowed_frequency_years` | integer | `3` | Once in this many years on average |

## Methods

### Raw-score exceedance fraction (`wq.criteria.raw_exceedance`)
Use when: The 10 % rule.

Count samples (or averaging-period values) beyond the criterion and divide by the number of values; the water is listed as not meeting the standard when the fraction exceeds the allowed fraction (commonly 10 percent).
- References: Smith2001 (Smith, E. P., Ye, K., Hughes, C., & Shabman, L. (2001). Statistical assessment of violations of water quality standards under Section 303(d) of the Clean Water Act. Environmental Science & Technology, 35(3), 606-612.)
- Implementations: `python:pandas.Series.gt`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Binomial test of the exceedance rate (`wq.criteria.binomial`)
Use when: A binomial test of the exceedance rate.

Test whether the true exceedance probability is greater than the allowed fraction with a one-sided exact binomial test on the number of exceedances in n samples; list as impaired when the null is rejected at the chosen confidence.
- References: Smith2001 (Smith, E. P., Ye, K., Hughes, C., & Shabman, L. (2001). Statistical assessment of violations of water quality standards under Section 303(d) of the Clean Water Act. Environmental Science & Technology, 35(3), 606-612.)
- Implementations: `python:scipy.stats.binomtest`, `r:stats::binom.test`
- Validation sources: cross_implementation: scipy binomtest versus R stats::binom.test
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Magnitude-duration-frequency exceedance (EPA aquatic-life criteria) (`wq.criteria.duration_frequency`)
Use when: Acute and chronic aquatic-life criteria.

Average the series over the criterion's duration (e.g. 1 hour acute, 4 days chronic); count excursions of the averaged series beyond the criterion magnitude; compare the excursion rate with the allowed frequency (once in 3 years on average).
- References: Stephan1985 (Stephan, C. E., Mount, D. I., Hansen, D. J., Gentile, J. H., Chapman, G. A., & Brungs, W. A. (1985). Guidelines for deriving numerical national water quality criteria for the protection of aquatic organisms and their uses (PB85-227049). U.S. Environmental Protection Agency.)
- Implementations: `python:pandas.Series.rolling`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Criterion, averaging period, exceedance count, n and decision rule.
