---
name: ocean.mixed_layer_depth
description: Mixed-layer depth from temperature and salinity profiles (Physical oceanography, coastal hydrodynamics and sea level).
---

# Mixed-layer depth from temperature and salinity profiles

`ocean.mixed_layer_depth` · Physical oceanography, coastal hydrodynamics and sea level · Vertical profiles: mixed layer, heat content, steric height. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `profile<$t,$s>[sea_water_temperature,sea_water_practical_salinity,sea_water_pressure]`
- Out `file`: `series<$t,$s>[mixed_layer_depth]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `criterion` | string (density, temperature) | `"density"` |  |
| `threshold` | number |  | 0.03 kg m-3 (density) or 0.2 degC (temperature) for de Boyer Montegut et al. (2004) |
| `reference_depth_m` | number | `10` |  |

## Methods

### de Boyer Montegut et al. (2004) threshold criterion (`mld.dbm2004`)
Take the value at 10 m as reference; the mixed-layer depth is the shallowest depth below it where potential density exceeds the reference by 0.03 kg m-3 (or temperature departs by 0.2 degC), found by linear interpolation between levels.
- References: deBoyerMontegut2004 (de Boyer Montégut, C., Madec, G., Fischer, A. S., Lazar, A., & Iudicone, D. (2004). Mixed layer depth over the global ocean: An examination of profile data and a profile-based climatology. Journal of Geophysical Research: Oceans, 109, C12003.)
- Validation sources: cross_implementation: Holte and Talley (2009) threshold MLD on the same Argo profiles
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Holte and Talley (2009) hybrid algorithm (`mld.holte_talley`)
Use when: Argo profiles.

Fit the mixed layer and thermocline as line segments, compute threshold and gradient estimates, and choose among the candidate depths with a decision tree tuned for Argo profiles; report the density-algorithm result (temperature and salinity variants also available).
- References: HolteTalley2009 (Holte, J., & Talley, L. (2009). A new algorithm for finding mixed layer depths with applications to Argo data and Subantarctic Mode Water formation. Journal of Atmospheric and Oceanic Technology, 26(9), 1920–1939.)
- Implementations: `python:holteandtalley.HolteAndTalley`
- Validation sources: published: Argo mixed layer climatology and per-profile MLDs (Holte et al.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Fixed temperature (0.5 degC) or density (0.125 kg m-3) threshold from the surface (`mld.levitus_threshold`)
Use when: Coarse climatological profiles.

Compute Absolute Salinity and Conservative Temperature; the mixed-layer depth is the first pressure where temperature departs from the surface value by 0.5 degC (or potential density by 0.125 kg m-3).
- References: deBoyerMontegut2004 (de Boyer Montégut, C., Madec, G., Fischer, A. S., Lazar, A., & Iudicone, D. (2004). Mixed layer depth over the global ocean: An examination of profile data and a profile-based climatology. Journal of Geophysical Research: Oceans, 109, C12003.)
- Implementations: `python:oceans.ocfis.mld`
- Validation sources: cross_implementation: Fixed threshold versus Holte and Talley MLD on the same profiles
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Criterion and threshold.

## Pitfalls
- Mixed-layer depths from different criteria can differ by tens of metres; compare only within one criterion.

## Where its data come from and go
- Fed by: dataset `argo-profiles`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 62 analyses that take any series.
