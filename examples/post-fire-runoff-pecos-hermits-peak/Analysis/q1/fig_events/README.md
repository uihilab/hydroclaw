# Pecos runoff figures

All figures are saved as 300-dpi PNG and vector PDF. Data and captions come only from the plan inputs.

## daily context

[PNG](daily_context.png) | [PDF](daily_context.pdf)

Daily mean USGS discharge and Open-Meteo precipitation sampled at the gage over the full study period. Dashed line: 6 April 2022, the Hermits Peak fire start, used as a chronological breakpoint. Point precipitation is not a catchment mean; no causal wildfire effect is inferred. Daily discharge cannot resolve instantaneous flood peaks.

## event runoff coefficients

[PNG](event_runoff_coefficients.png) | [PDF](event_runoff_coefficients.pdf)

Individual separated events, colored before or after 6 April 2022; gray events straddle the breakpoint and are excluded from comparisons. The coefficient axis is logarithmic and retains all values, including coefficients above one (outlined), which can reflect snowmelt, spatially mismatched precipitation or event pairing. Bottom: maximum daily mean discharge within each event, not an instantaneous peak. Labels identify the largest events.

## rainfall response

[PNG](rainfall_response.png) | [PDF](rainfall_response.pdf)

Event quickflow depth and peak daily mean discharge against paired point precipitation. Both axes are logarithmic, with every event retained. Colors indicate chronological period. This diagnostic exposes differences in event rainfall and response; it is not a fitted fire-effect model.

## event seasonality

[PNG](event_seasonality.png) | [PDF](event_seasonality.pdf)

Event response by start month, with deterministic horizontal offsets for legibility. Coefficients above one are retained. Spring responses can include snowmelt; a July-September comparison is supplied separately as a seasonal sensitivity check. Counts differ between periods and these plots are not event-frequency estimates.

## before after comparison

[PNG](before_after_comparison.png) | [PDF](before_after_comparison.pdf)

Individual events (dots), medians (diamonds) and 95% percentile bootstrap intervals (bars). Columns: all events and July-September events. Whole water years with events are resampled within each period (4,999 replicates), preserving within-year event clustering. The small number of post-breakpoint years limits uncertainty assessment. Events straddling 6 April 2022 are excluded; coefficients above one are retained. Differences are descriptive and do not establish a wildfire effect.

## Data coverage

[PNG](../coverage_fig/data_coverage.png) | [PDF](../coverage_fig/data_coverage.pdf) | [Coverage table](../coverage_fig/datasets.csv)

## Supporting tables

[Before/after summary and uncertainty](before_after_summary.csv) | [Largest events](largest_events.csv) | [Flagged coefficients](coefficients_above_one.csv) | [All event diagnostics](events_with_diagnostics.csv)

## Interpretation and units

Discharge: ft3/s. Precipitation and runoff depth: inches. Coefficients: dimensionless. The event CSV originally contains cfs and mm; values are converted to SI before display conversion. Chronological comparison does not demonstrate burned-basin exposure or causation. The retained locator map has an unresolved basin-area discrepancy relative to the USGS metadata used for event normalization, so its basin outline must be verified separately. Confirm overlap of the fire footprint with the contributing basin and use catchment-average precipitation before attributing response differences to fire. No observations or coefficients above one are removed. The original Lyne-Hollick event separation is reused unchanged. July-September is a diagnostic subset, not a snowmelt classification. Bootstrap intervals are conditional on observed water years and may be unstable with few post-breakpoint years. Partial water years are retained as chronological groups.
