---
name: hydro-streamflow-analysis
description: Daily streamflow analysis at gages (QA/QC, flow-duration curves, baseflow and BFI, signatures, timing, recession, water balance); use for gage-based studies.
---

# Streamflow Analysis

## Tools
- Data: `fetch.streamflow.daily` and `fetch.site.metadata` (`hydro-fetch-usgs`; drainage area for runoff depth). Then `qaqc.streamflow` (`hydro-qaqc-streamflow`).
- Analysis capabilities: `baseflow.separation` (`hydro-baseflow-separation`, validated; packages baseflow, lfstat), `streamflow.fdc`, `streamflow.signatures` (hydrosignatures, `r-fasstr`), `streamflow.timing`, `recession.analysis`, `events.rainfall_runoff` (hydroEvents), `lowflow.statistics`, `stats.percentile_rank` (`hydro-percentile-rank`), `balance.catchment` (`hydro-water-balance`, validated), `balance.budyko`, `balance.elasticity`.
- Recipe `baseflow-water-balance`: daily flow → QA/QC → baseflow → climate → water balance → figure.
- Sequence: `find_tools "baseflow"` (or "signatures", "flow duration") → `plan_study` with the recipe or `goal {capability: ...}`, `forEach` over gages → `run_plan`. Flood quantiles: hydro-frequency-analysis. Trends in signatures: hydro-trend-statistics.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| Lyne–Hollick filter, 3 passes, α 0.925 (`bf.lyne_hollick`) | Default BFI; comparable with CAMELS and most literature | LyneHollick1979, NathanMcMahon1990, Ladson2013 |
| Eckhardt filter (`bf.eckhardt`) | BFImax by aquifer type is known or estimable | Eckhardt2005 |
| UKIH smoothed minima (`bf.ukih`) | European low-flow practice (lfstat) | — |
| Chapman–Maxwell (`bf.chapman_maxwell`); HYSEP (`bf.hysep`) | Comparison with older USGS studies | Chapman1999, SlotoCrouse1996 |
| Period-of-record FDC (`fdc.period_of_record`) | Q5, Q50, Q95 and FDC slope | VogelFennessey1994 |
| CAMELS signatures (`sig.camels`) | Cross-basin comparison; large-sample studies | Addor2017, Addor2018 |
| Centre of timing (`timing.center_of_volume`) | Snowmelt timing shifts | Stewart2005 |
| Master recession curve (`rec.master_curve`) | Recession constant k | Tallaksen1995, Gnann2021 |
| Event runoff coefficients (`ev.hydroevents_baseflow`) | Event-scale response to rainfall | WaskoGuo2022 |
| Water-year closure (`wb.water_year_closure`); GRACE storage (`wb.grace_storage`) | P − ET − ΔS − Q residuals, runoff ratio | Watkins2015 (GRACE) |
| Budyko (`budyko.fu_zhang`, `budyko.choudhury_yang`); elasticity (`elas.nonparametric`) | Long-term partitioning and sensitivity to P | Zhang2004, Yang2008, Sankarasubramanian2001 |

No tool yet: median annual FDC (`fdc.median_annual`), TOSSH set (`sig.tossh`), spring pulse onset (`timing.spring_pulse`), Brutsaert–Nieber recession (`rec.brutsaert_nieber`). Follow step 4 of CLAUDE.md.

## Data and checks
- Input: daily mean discharge `series<daily,point>[discharge]`, canonical m3 s-1; USGS delivers ft3 s-1 and the skills read `flow_cfs` by default. Drainage area converts flow to runoff depth (mm).
- QA/QC (`hydro-qaqc-streamflow`): negatives set to missing, gaps up to `max_gap_days` (7) interpolated linearly, values with |z| > 4 on log flow flagged (not removed); claim checks `no_negative_flow`, `gap_fraction_lt_05`, `record_gt_10yr/20yr/30yr`.
- `complete` (signatures, FDC, baseflow) is checked by `qaqc.completeness`. Use water years (Oct–Sep, `year_start_month: 10`).
- Baseflow claims: `bfi_in_range`, `record_gt_5yr`. Water balance claims: `complete_water_years_ge_10`, `runoff_ratio_physical`, `closure_lt_10pct`. Percentile rank: `n_compared_ge_30`.

## Reporting
- Site table: gage id, drainage area, period, missing fraction, mean flow, runoff (mm yr-1), runoff ratio, BFI with the filter and parameters, Q5, Q50, Q95, FDC slope, centre of timing.
- Water balance: mean annual P, Q, ET (or P − Q) and residual by water year.
- Figures: hydrograph with baseflow (`figure.timeseries`), FDC on a probability axis.
- Methods text comes from the run record; cite the run for each number.

## Pitfalls
- Provisional, ice-affected and estimated values are flagged by USGS; decide whether to keep them and record the decision with `record_decision`.
- Interpolating long gaps fabricates recessions and biases low-flow statistics; leave gaps longer than `max_gap_days` missing.
- BFI depends on the filter, α and number of passes. Compare only BFIs from the same settings; a filter BFI is not a measured groundwater flux.
- Regulation, diversions and urbanization alter every signature; check the site metadata before interpreting.
- Zero-flow days break log transforms and recession fits; report the zero-flow fraction for intermittent streams.
- Unit errors in drainage area (mi2 vs km2) or flow (ft3 s-1 vs m3 s-1) show up as runoff ratios above 1.
