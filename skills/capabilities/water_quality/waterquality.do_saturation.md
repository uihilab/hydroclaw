---
name: waterquality.do_saturation
description: Dissolved-oxygen saturation concentration from water temperature, pressure and salinity (Water quality).
---

# Dissolved-oxygen saturation concentration from water temperature, pressure and salinity

`waterquality.do_saturation` · Water quality · Stream metabolism and dissolved-oxygen saturation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[water_temperature]`
- In `pressure`: `series<$t,$s>[air_pressure] (optional)`
- Out `file`: `series<$t,$s>[dissolved_oxygen_saturation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `salinity` | number | `0` |  |
| `elevation_m` | number |  | Used for barometric pressure when no pressure series is given |

## Methods

### Oxygen solubility from Garcia and Gordon's fit to Benson and Krause data (`wq.dosat.garcia_benson`)
Use when: Default (Garcia–Gordon fit to Benson–Krause data).

Compute oxygen solubility at 1 atm from water temperature (and salinity) with the Garcia-Gordon polynomial fitted to the Benson-Krause data, then scale by barometric pressure corrected for water-vapour pressure.
- References: GarciaGordon1992 (Garcia, H. E., & Gordon, L. I. (1992). Oxygen solubility in seawater: Better fitting equations. Limnology and Oceanography, 37(6), 1307-1312.); BensonKrause1984 (Benson, B. B., & Krause, D., Jr. (1984). The concentration and isotopic fractionation of oxygen dissolved in freshwater and seawater in equilibrium with the atmosphere. Limnology and Oceanography, 29(3), 620-632.)
- Implementations: `r:LakeMetabolizer::o2.at.sat.base`, `r:streamMetabolizer::calc_DO_sat`, `python:gsw.O2sol_SP_pt`
- Validation sources: published: USGS DOTABLES dissolved-oxygen solubility tables
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Oxygen solubility from Weiss (1970) (`wq.dosat.weiss`)
Use when: Comparison with older studies.

Compute oxygen solubility in moist air at 1 atm from Weiss's temperature-salinity equation and scale by barometric pressure.
- References: Weiss1970 (Weiss, R. F. (1970). The solubility of nitrogen, oxygen and argon in water and seawater. Deep Sea Research and Oceanographic Abstracts, 17(4), 721-735.)
- Implementations: `r:LakeMetabolizer::o2.at.sat.base`
- Validation sources: cross_implementation: Weiss versus Garcia-Benson solubility and USGS DOTABLES
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-continuous-wq`, dataset `usgs-daily-wq`, `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 62 analyses that take any series.
