---
name: hydro-time-series-plots
description: Generates time series visualizations such as hydrographs, flow duration curves, and drought timelines.
version: 1.0

inputs:
  - id: time_series_data
    label: Time Series Data
    type: file
    required: true
    formats: [CSV, NetCDF]
    description: Time series hydrology data (e.g., discharge, SPI/SPEI) to visualize.

outputs:
  - id: time_series_plot
    label: Time Series Plot
    path: Figures/
    format: PNG
    description: Visualization of the time series data (hydrograph, timeline, or FDC).

creates_directories:
  - Figures/

requires:
  skills: []
  packages: [matplotlib, pandas, numpy]
  credentials: []
  system: []

handoff_to: []
---

> **Figure style.** Use HydroClaw's publication style (figures4papers conventions): `from hydro_style import apply_publication_style, finalize_figure, ROLE_COLORS, PALETTE, SEASON_COLORS, VAR_COLORS` in method scripts (run_method), or the `hydro-plot-timeseries` / `hydro-plot-frequency` skills. Reference dataset in `ROLE_COLORS['reference']`, evaluated in `ROLE_COLORS['evaluated']`; no top/right spines, frameless legends, 300 dpi PNG + PDF. Layout patterns: the `scientific-figure-making` skill.

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: figure.timeseries (hydro-plot-timeseries), figure.frequency (hydro-plot-frequency). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill generates specific time series visualizations for hydrology data, including hydrographs showing discharge over time, flow duration curves on logarithmic scales, and drought timelines using SPI or SPEI data.

### What you need before running this skill
1. Processed time series data loaded into a pandas DataFrame or similar structure.
2. Required Python packages: matplotlib, pandas, numpy.

### What this skill produces
- Time series visualizations (e.g., hydrograph.png, drought_timeline.png, flow_duration_curve.png) saved in the Figures/ directory.

### Directory structure created
```
Figures/
```

### Passing output to the next skill
Outputs are final visualization files intended for user consumption rather than further processing.

# Generate Time Series Plots

A focused skill designed to generate time series visualizations for hydrology data.

## When to use this skill

**Use this skill when:**
- Plotting hydrographs (discharge vs time).
- Creating drought timelines (SPI/SPEI bar charts).
- Generating double-axis plots (e.g., precipitation vs streamflow).
- Constructing Flow Duration Curves (FDC).
- Visualizing temporal anomaly heatmaps.

## Hydrograph Plotting

```python
import matplotlib.pyplot as plt
import os

def plot_hydrograph(time_series, flood_threshold=None, title="Hydrograph", output_dir="Figures/"):
    """Plots discharge vs time with optional flood threshold."""
    os.makedirs(output_dir, exist_ok=True)
    
    fig, ax = plt.subplots(figsize=(12, 5))
    ax.plot(time_series.index, time_series.values, color='blue', linewidth=1.5, label='Discharge')
    
    if flood_threshold:
        ax.axhline(y=flood_threshold, color='red', linestyle='--', label='Flood Threshold')
        
    ax.set_ylabel('Discharge (cms)')
    ax.set_title(title)
    ax.grid(True, linestyle=':', alpha=0.6)
    ax.legend()
    
    plt.tight_layout()
    plt.savefig(os.path.join(output_dir, 'hydrograph.png'), dpi=300)
    plt.close()
```

## Drought Timeline (SPI/SPEI)

```python
import numpy as np
import matplotlib.pyplot as plt
import os

def plot_drought_timeline(spi_series, title="SPI Timeline", output_dir="Figures/"):
    """Plots SPI/SPEI bar chart with positive (blue) and negative (red) values."""
    os.makedirs(output_dir, exist_ok=True)
    
    fig, ax = plt.subplots(figsize=(12, 4))
    
    # Mask positive and negative for coloring
    pos = spi_series > 0
    neg = spi_series <= 0
    
    ax.bar(spi_series.index[pos], spi_series.values[pos], color='blue', width=30, align='center')
    ax.bar(spi_series.index[neg], spi_series.values[neg], color='red', width=30, align='center')
    
    ax.axhline(0, color='black', linewidth=1)
    ax.axhline(-1.5, color='orange', linestyle='--', linewidth=1, label='Severe Drought')
    ax.axhline(-2.0, color='darkred', linestyle='--', linewidth=1, label='Extreme Drought')
    
    ax.set_ylabel('SPI')
    ax.set_title(title)
    ax.legend()
    
    plt.tight_layout()
    plt.savefig(os.path.join(output_dir, 'drought_timeline.png'), dpi=300)
    plt.close()
```

## Flow Duration Curve

```python
import numpy as np
import matplotlib.pyplot as plt
import os

def plot_flow_duration_curve(discharge_series, output_dir="Figures/"):
    """Plots Flow Duration Curve (exceedance probability on log scale)."""
    os.makedirs(output_dir, exist_ok=True)
    
    sorted_flow = np.sort(discharge_series.dropna())[::-1]
    exceedance_prob = np.arange(1, len(sorted_flow) + 1) / (len(sorted_flow) + 1) * 100
    
    fig, ax = plt.subplots(figsize=(8, 6))
    ax.plot(exceedance_prob, sorted_flow, color='black', linewidth=2)
    ax.set_yscale('log')
    
    ax.set_xlabel('Exceedance Probability (%)')
    ax.set_ylabel('Discharge (cms) [Log Scale]')
    ax.set_title('Flow Duration Curve')
    ax.grid(True, which="both", ls="--")
    
    plt.savefig(os.path.join(output_dir, 'flow_duration_curve.png'), dpi=300)
    plt.close()
```

## Agent Best Practices

1. **Colors:** Use intuitive colors (blue for wet/discharge, red/orange for drought).
2. **Double-Axis Plots:** For double-axis plots (precip and streamflow), invert the secondary y-axis for precipitation at the top of the chart.
3. **Resolution:** Save all figures to `Figures/` at 300 DPI.
