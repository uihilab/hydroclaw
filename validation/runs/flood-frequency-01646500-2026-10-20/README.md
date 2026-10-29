# HydroClaw study run: flood frequency at USGS 01646500

**Pipeline:** `swarm-1792530845338-a35284`  
**Status:** complete  
**Run date:** 2026-10-20  
**Study period:** water years 1931–2025 (95 annual peaks)

## Input and execution

The input is HydroClaw's checked-in validation fixture, `Data/source/usgs_01646500_peaks.csv`, copied to the study's `Data/raw/` by the project-local `local-validation-peaks` adapter. The analysis then ran the standard `flood-frequency` recipe through HydroClaw's planner and pipeline executor: LP3 flood frequency, Mann–Kendall trend and Pettitt change point, and two figures. The plan and each step's execution provenance, output hashes, and claim checks are under `.hydroclaw/`.

This run used the local fixture and made no live USGS request. To rerun it from the repository root, use:

```powershell
node validation/runs/flood-frequency-01646500-2026-10-20/run-study.mjs
```

## Results

| Return period | Estimate (cfs) | 90% interval (cfs) |
|---:|---:|---:|
| 2 years | 113,970.9 | 104,495.4–124,235.9 |
| 10 years | 225,496.0 | 202,286.3–256,284.0 |
| 100 years | 412,752.7 | 352,297.1–501,820.4 |
| 500 years | 578,274.8 | 478,115.7–732,975.8 |

The fit used LP3 method of moments with Bulletin 17B confidence limits; it did **not** use Bulletin 17C's Expected Moments Algorithm. The Anderson–Darling bootstrap p-value was 0.0699 (1,000 replicates), just above the recipe's 0.05 pass threshold. No low outliers were flagged.

The modified Mann–Kendall result was not significant (p = 0.926832); Pettitt's change-point result was not significant (p = 0.962397). These tests did not detect a monotonic trend or a change point in this series.

## Limits

These are reproducibility-run outputs, not new operational design-flow determinations. The checked-in fixture is not a fresh retrieval from USGS. The LP3 stationarity assumptions and Bulletin 17B approximation apply, and the 500-year estimate extrapolates far beyond the 95-year observed record. A fit p-value above 0.05 is not evidence that the distribution is definitively correct. The trend results also do not establish stationarity; they report that these tests did not detect a trend or change point.

`hydro-flood-frequency` reported a **local claim pass** for its configured checks. That should not be read as an independent scientific review of the method or data. See `.hydroclaw/plan.json`, `.hydroclaw/pipelines/`, `.hydroclaw/runs/`, `Analysis/outputs/`, and `Figures/` for the saved record and outputs.
