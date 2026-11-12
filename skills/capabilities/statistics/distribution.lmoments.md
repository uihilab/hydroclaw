---
name: distribution.lmoments
description: Sample L-moments and L-moment ratios (Statistics).
---

# Sample L-moments and L-moment ratios

`distribution.lmoments` · Statistics · Distribution fitting, model selection and sample L-moments. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `nmom` | integer | `4` |  |
| `trim` | integer[] | `[0,0]` | Lower and upper trimming for TL-moments |

## Methods

### Sample L-moments from unbiased probability-weighted moments (`lmoments.unbiased`)
Sort the sample; compute unbiased probability-weighted moments b0..b(r-1); convert them to L-moments l1..lr and ratios t = l2/l1, t3 = l3/l2, t4 = l4/l2.
- References: Hosking1990 ()
- Implementations: `python:lmoments3.lmom_ratios`, `r:lmom::samlmu`, `r:lmomco::lmoms`
- Validation sources: cross_implementation: lmoments3 versus lmom::samlmu versus lmomco::lmoms; published: Hosking and Wallis (1997) Cascades annual precipitation sample L-moments (lmomRFA::Cascades)
- Runs: package call `lmom::samlmu`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual peaks 1991-2020

### Trimmed L-moments (TL-moments) (`lmoments.trimmed`)
Compute L-moments of the conceptual sample with the smallest t1 and largest t2 order statistics trimmed, reducing the influence of outliers; report TL-moment ratios.
- References: ElamirSeheult2003 (Elamir, E. A. H., & Seheult, A. H. (2003). Trimmed L-moments. Computational Statistics & Data Analysis, 43(3), 299–314.)
- Implementations: `r:lmomco::TLmoms`
- Validation sources: package_tests: lmomco examples for TLmoms
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 10 values: checked by `qaqc.completeness`
