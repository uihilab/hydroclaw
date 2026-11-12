---
name: hydro-water-quality
description: Water quality: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: water_quality
---

# Water quality

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Across the domain
- Pair each sample with the daily discharge of the same date before C-Q, load, flow-normalization, trend and rating analyses.
- Keep nondetects as censored values with their detection limit, never as zero or half the limit; substitution biases means and trends, worst with changing detection limits.
- Report for every analysis: site, constituent and parameter code, sample count and censored fraction, period, water year and discharge source.

## Tools

### Water-quality samples, sensors, assessments and model outputs
- `fetch.waterquality.samples`: Discrete water-quality samples (Water Quality Portal or USGS Samples)
- `fetch.waterquality.continuous`: USGS continuous (instantaneous) or daily water-quality sensor values
- `fetch.attains`: EPA ATTAINS water-quality assessments and impairments
- `fetch.sparrow`: USGS SPARROW modelled loads and yields by reach catchment

### Concentration-discharge relationships and storm hysteresis
- `waterquality.cq.relationship`: Concentration-discharge relationship: power-law slope, variability ratio, breakpoints
- `waterquality.cq.hysteresis`: Storm-event concentration-discharge hysteresis indices

### Constituent loads, flow normalization and yields
- `waterquality.loads`: Daily and annual constituent loads from samples and daily discharge
- `waterquality.flow_normalized`: Annual flow-normalized concentration and flux (stationary or generalized flow normalization)
- `waterquality.flow_normalized.uncertainty`: Confidence bands on annual flow-normalized concentration and flux
- `waterquality.yield`: Constituent yields: annual loads per unit drainage area

### Water-quality trends (WRTDS, flow-adjusted Kendall, censored data)
- `waterquality.trend`: Change in flow-normalized concentration and flux between years or periods
- `waterquality.flow_adjust`: Flow-adjusted concentrations (residuals from a concentration-discharge fit), for trend tests

### Censored-data statistics and load-model diagnostics
- `waterquality.censored.summary`: Summary statistics and percentiles of data with nondetects (left-censored values)
- `waterquality.loads.diagnostics`: Load-model diagnostics: flux bias statistic and residual summaries

### Sediment rating curves and surrogate regressions
- `sediment.rating_curve`: Suspended-sediment rating curve and daily sediment concentration and load
- `waterquality.surrogate_regression`: Continuous concentration from a sensor surrogate (turbidity, specific conductance) by regression on samples

### Stream metabolism and dissolved-oxygen saturation
- `metabolism.stream`: Daily stream metabolism (GPP, ER, K600) from diel dissolved oxygen
- `waterquality.do_saturation`: Dissolved-oxygen saturation concentration from water temperature, pressure and salinity

### Stream temperature and air-water relations
- `temperature.air_water`: Stream temperature from air temperature (regression and thermal sensitivity)

### Exceedance of water-quality criteria
- `waterquality.criteria_exceedance`: Exceedance of a water-quality criterion (magnitude, averaging duration, allowed frequency)

### Water-quality figures
- `figure.waterquality`: Water-quality figures: WRTDS concentration surface contours, concentration versus discharge
