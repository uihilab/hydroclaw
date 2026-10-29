---
name: hydro-time-series-plots
description: Use when a study needs time-series figures (hydrographs, P–Q plots, SPI timelines, flow-duration and frequency curves); covers tools, options, and checks.
---

# Time-series figures

## Tools
- `figure.timeseries`: compute skill `hydro-plot-timeseries`. Params: `files` (a path, or a JSON array of `{file, col, label, color, axis}`; `axis: 2` puts a series on the right axis), `col`, `title`, `ylabel`, `y2label`, `date_col` (default `date`), `threshold`, `threshold_label`, `output_name`, `output_dir` (default `Figures`), `style` (`hydro` | `mono` | `drought`).
- `figure.frequency`: compute skill `hydro-plot-frequency` (params `table_file`, `ams_file`, `title`, `label`); return-level curve with confidence band and Weibull plotting positions.
- `figure.comparison` (method `figure.comparison.matplotlib`): scatter or 1:1 plot of two estimates with metrics.
- Flow-duration curves: compute the table with `streamflow.fdc` (methods `fdc.period_of_record`, `fdc.median_annual`), then plot it.
- Figures the skills do not cover (inverted precipitation axis, SPI bars, log-scale FDC): `run_method` with method `figure.timeseries.matplotlib` and `hydro_style` (`apply_publication_style`, `finalize_figure`, `ROLE_COLORS`, `VAR_COLORS`, `DROUGHT_CLASS_COLORS`).
- Sequence: add a figure step that depends on the analysis step in `plan_study` → `run_plan`; or `hydro run_hydro_skill` with `hydro-plot-timeseries` for one figure.

## Choosing a figure
| Figure | When to use | Tool | Reference |
|---|---|---|---|
| Hydrograph | Discharge over time, events, thresholds | `hydro-plot-timeseries` (`threshold`) | Hunter2007 |
| Precipitation and flow | Event response; precipitation on an inverted right axis | `run_method` | Hunter2007 |
| SPI or SPEI timeline | Drought periods; bars coloured by sign or class | `run_method` (`DROUGHT_CLASS_COLORS`) | McKee1993 |
| Flow-duration curve | Flow regime, low-flow comparison; log y-axis | `streamflow.fdc` + `run_method` | VogelFennessey1994 |
| Frequency curve | Flood or precipitation return levels | `hydro-plot-frequency` | Hunter2007 |
| Product vs reference | Evaluation of a dataset against observations | `figure.comparison` | Hunter2007 |

## Data and checks
- One date column (ISO 8601) and one numeric column per series; set `col` when a file has several.
- Units in every axis label; state the time step (daily mean, monthly total).
- Aggregate long daily records (`transform.resample`) before plotting decades; use water years (`year_start_month: 10`) for U.S. streamflow.
- Reference dataset in `ROLE_COLORS['reference']`, evaluated dataset in `ROLE_COLORS['evaluated']`.
- SPI classes follow McKee1993: −1.0 moderate, −1.5 severe, −2.0 extreme drought.

## Reporting
- Caption: variables and units, site or domain, period, datasets, aggregation, and what the threshold lines mean.
- Quote numbers from the analysis run records, not read from the figure.
- Figures are written as 300-dpi PNG and PDF to `Figures/`; name the figure's run record when citing it.

## Pitfalls
- Lines drawn across gaps imply data that do not exist; leave gaps as breaks and report missing fractions.
- Log axes cannot show zero flow; note the number of zero days on an FDC instead of dropping them silently.
- Dual axes invite false visual correlation; use them only for precipitation and flow, and label both axes.
- Mixed units (ft³ s-1 from `hydro-fetch-usgs` and m³ s-1 elsewhere) on one axis are wrong; convert first.
- Smoothing (rolling means) must be stated with its window in the caption.
