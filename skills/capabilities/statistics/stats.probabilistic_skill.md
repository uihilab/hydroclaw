---
name: stats.probabilistic_skill
description: Probabilistic forecast skill (CRPS, Brier score, reliability, rank histogram) (Statistics).
---

# Probabilistic forecast skill (CRPS, Brier score, reliability, rank histogram)

`stats.probabilistic_skill` · Statistics · Probabilistic forecast verification. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]:ensemble`
- In `obs`: `series<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `event_threshold` | number |  | Threshold defining the binary event for Brier score and reliability |
| `n_bins` | integer | `10` |  |
| `reference` | string (climatology, persistence, none) | `"climatology"` |  |

## Methods

### Continuous ranked probability score of ensemble forecasts (`crps.ensemble`)
For each time, the CRPS is the integrated squared difference between the ensemble empirical distribution function and the step function at the observation (equivalently E|X - y| - 0.5·E|X - X'|); average over times and compare with a climatological reference as a skill score.
- References: Hersbach2000 (Hersbach, H. (2000). Decomposition of the continuous ranked probability score for ensemble prediction systems. Weather and Forecasting, 15(5), 559–570.); GneitingRaftery2007 (Gneiting, T., & Raftery, A. E. (2007). Strictly proper scoring rules, prediction, and estimation. Journal of the American Statistical Association, 102(477), 359–378.)
- Implementations: `python:properscoring.crps_ensemble`, `python:scoringrules.crps_ensemble`, `r:scoringRules::crps_sample`
- Validation sources: check_values: Closed-form CRPS of a normal predictive distribution (scoringRules::crps_norm) approached by large ensembles; properscoring tests; cross_implementation: properscoring versus scoringRules::crps_sample
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Brier score with reliability-resolution-uncertainty decomposition (`brier.decomposition`)
Convert the ensemble to event probabilities (fraction of members above event_threshold); the Brier score is the mean squared difference from the binary outcome; bin forecast probabilities to decompose it into reliability, resolution and uncertainty; the skill score is relative to climatology.
- References: Brier1950 (Brier, G. W. (1950). Verification of forecasts expressed in terms of probability. Monthly Weather Review, 78(1), 1–3.); Murphy1973 (Murphy, A. H. (1973). A new vector partition of the probability score. Journal of Applied Meteorology, 12(4), 595–600.)
- Implementations: `python:properscoring.brier_score`, `python:xskillscore.brier_score`, `r:verification::brier`
- Validation sources: cross_implementation: properscoring brier_score versus verification::brier (score and decomposition)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Reliability diagram with consistency bars (`reliability.diagram`)
Bin forecast probabilities; plot the observed relative frequency of the event in each bin against the mean forecast probability, with bin counts and consistency bars from resampling a perfectly reliable forecast.
- References: BrockerSmith2007 (Bröcker, J., & Smith, L. A. (2007). Increasing the reliability of reliability diagrams. Weather and Forecasting, 22(3), 651–661.); Murphy1973 (Murphy, A. H. (1973). A new vector partition of the probability score. Journal of Applied Meteorology, 12(4), 595–600.)
- Implementations: `python:xskillscore.reliability`, `r:verification::reliability.plot`
- Validation sources: cross_implementation: xskillscore reliability versus verification::verify(frcst.type='prob') bin frequencies
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Rank (Talagrand) histogram (`rank_histogram.talagrand`)
For each time, find the rank of the observation within the sorted ensemble (ties broken at random); the histogram of ranks over times is flat for a statistically consistent ensemble, U-shaped when under-dispersive and dome-shaped when over-dispersive; a chi-squared test measures departure from flatness.
- References: Hamill2001 (Hamill, T. M. (2001). Interpretation of rank histograms for verifying ensemble forecasts. Monthly Weather Review, 129(3), 550–560.)
- Implementations: `python:xskillscore.rank_histogram`
- Validation sources: check_values: Flat expected histogram when observations are drawn from the same distribution as the members
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
