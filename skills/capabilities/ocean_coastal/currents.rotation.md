---
name: currents.rotation
description: Rotate currents to principal or chosen axes (Physical oceanography, coastal hydrodynamics and sea level).
---

# Rotate currents to principal or chosen axes

`currents.rotation` · Physical oceanography, coastal hydrodynamics and sea level · Current rotation, principal axes and tidal ellipses. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[eastward_sea_water_velocity,northward_sea_water_velocity]`
- Out `file`: `series<$t,$s>[along_axis_sea_water_velocity,cross_axis_sea_water_velocity]`
- Out `axes`: `table<static,$s>[eastward_sea_water_velocity,northward_sea_water_velocity]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `angle_deg` | number |  | Rotation angle counterclockwise from east; principal axis when omitted |

## Methods

### Principal-axis rotation (`rotation.principal_axes`)
Use when: Dominant flow direction.

Compute the covariance matrix of the demeaned east and north components; the major principal axis is the eigenvector of the largest eigenvalue; rotate the velocities onto the major (along) and minor (cross) axes and report the angle and variances.
- References: ThomsonEmery2014 (Thomson, R. E., & Emery, W. J. (2014). Data analysis methods in physical oceanography (3rd ed.). Elsevier.)
- Implementations: `python:oceans.ocfis.pcaben`, `python:numpy.linalg.eigh`
- Validation sources: cross_implementation: oceans.ocfis.pcaben versus numpy eigen-decomposition
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Rotation to a chosen axis (e.g. along-shore) (`rotation.fixed_angle`)
Use when: Along-shore or channel axes.

Rotate the east and north components counterclockwise by the given angle (for example the local shoreline or channel orientation) to obtain along- and cross-axis components.
- References: ThomsonEmery2014 (Thomson, R. E., & Emery, W. J. (2014). Data analysis methods in physical oceanography (3rd ed.). Elsevier.)
- Implementations: `r:oce::rotateAboutZ`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Rotation angle and variance on each axis.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 65 analyses that take any series.
