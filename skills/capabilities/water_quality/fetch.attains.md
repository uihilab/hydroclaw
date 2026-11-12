---
name: fetch.attains
description: EPA ATTAINS water-quality assessments and impairments (Water quality).
---

# EPA ATTAINS water-quality assessments and impairments

`fetch.attains` · Water quality · Water-quality samples, sensors, assessments and model outputs. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,region>[]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `state` | string |  |  |
| `organization` | string |  |  |
| `huc` | string |  | HUC-12 for huc12_summary |
| `assessment_unit` | string |  |  |
| `cycle` | integer |  |  |
| `service` | string (assessments, assessmentUnits, huc12summary, actions) | `"assessments"` |  |

## Methods

### EPA ATTAINS web services (`wq.fetch.attains`)
Query the ATTAINS assessments, assessment-unit or HUC-12 summary services (api.data.gov key) and flatten use attainments and impairment causes to one row per assessment unit, use and cause.
- References: EPA_ATTAINS (U.S. Environmental Protection Agency. (2024). ATTAINS: Assessment, Total Maximum Daily Load (TMDL) Tracking and Implementation System. https://www.epa.gov/waterdata/attains)
- Implementations: `r:rATTAINS::assessments`, `r:rATTAINS::huc12_summary`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### EPA ATTAINS assessment decisions and impairment causes (Clean Water Act 303(d)/305(b)) (`epa-attains`)
U.S. EPA. United States assessment units, 2002-present reporting cycles. Access needs credentials (token). Cite EPA_ATTAINS.
- Decisions follow each state's methods and cycles; do not compare impairment counts across states as measurements.
