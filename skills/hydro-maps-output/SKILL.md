---
name: hydro-maps-output
description: Generates publication-quality spatial maps from gridded hydrology data using Cartopy and Matplotlib.
version: 1.0

inputs:
  - id: gridded_data
    label: Gridded Hydrology Data
    type: file
    required: true
    formats: [NetCDF]
    description: The processed spatial data array to be plotted.

outputs:
  - id: map_png
    label: Spatial Map (PNG)
    path: Figures/
    format: PNG
    description: Publication-quality spatial map image.
  - id: map_pdf
    label: Spatial Map (PDF)
    path: Figures/
    format: PDF
    description: Publication-quality spatial map document.

creates_directories:
  - Figures/

requires:
  skills: [hydro-spatial-domain]
  packages: [matplotlib, cartopy, xarray, numpy]
  credentials: []
  system: []

handoff_to: []
---

> **Figure style.** Use HydroClaw's publication style (figures4papers conventions): `from hydro_style import apply_publication_style, finalize_figure, ROLE_COLORS, PALETTE, SEASON_COLORS, VAR_COLORS` in method scripts (run_method), or the `hydro-plot-timeseries` / `hydro-plot-frequency` skills. Reference dataset in `ROLE_COLORS['reference']`, evaluated in `ROLE_COLORS['evaluated']`; no top/right spines, frameless legends, 300 dpi PNG + PDF. Layout patterns: the `scientific-figure-making` skill.

## Skill Contract

### What this skill does
This skill generates publication-quality 2D spatial maps and anomaly maps from gridded hydrology data, incorporating cartographic features like coastlines, borders, and rivers using Cartopy and Matplotlib.

### What you need before running this skill
1. Processed gridded hydrology data (e.g., NetCDF format) ready for plotting.
2. Required Python packages: matplotlib, cartopy, xarray, numpy.

### What this skill produces
- Publication-quality map images (PNG) saved in the Figures/ directory.
- Publication-quality map documents (PDF) saved in the Figures/ directory.

### Directory structure created
```
Figures/
```

### Passing output to the next skill
Outputs are final visualization files intended for user consumption rather than further processing.

# Generate Spatial Maps

A focused skill designed to generate publication-quality spatial maps from gridded hydrology data.

## When to use this skill

**Use this skill when:**
- Plotting spatial distributions of precipitation, temperature, or drought indices.
- Generating anomaly maps.
- Adding cartographic features (coastlines, country borders, rivers) to data plots.

**Key features:**
- Utilizes `matplotlib` and `cartopy`.
- Handles proper map projections (PlateCarree, Mercator, Albers).

## Quick Start: Spatial Anomaly Map

```python
import xarray as xr
import matplotlib.pyplot as plt
import cartopy.crs as ccrs
import cartopy.feature as cfeature
import numpy as np
import os

def plot_spatial_anomaly(data_array, title, output_name, cmap='RdBu_r', output_dir="Figures/"):
    """
    Plots a 2D spatial anomaly map with cartographic features.
    """
    os.makedirs(output_dir, exist_ok=True)
    
    # Determine symmetric vmin/vmax for anomaly colormaps
    vmax = np.nanmax(np.abs(data_array.values))
    vmin = -vmax
    
    fig = plt.figure(figsize=(10, 8))
    # Use PlateCarree or appropriate regional projection
    ax = plt.axes(projection=ccrs.PlateCarree())
    
    # Add cartopy features
    ax.add_feature(cfeature.COASTLINE, linewidth=0.8)
    ax.add_feature(cfeature.BORDERS, linewidth=0.5, linestyle=':')
    ax.add_feature(cfeature.RIVERS, edgecolor='blue', linewidth=0.3)
    ax.add_feature(cfeature.STATES, linewidth=0.2)
    
    # Mask ocean pixels implicitly by adding LAND/OCEAN features or via data masking
    ax.add_feature(cfeature.OCEAN, facecolor='lightgray', zorder=1)
    
    # Plot data (ensure zorder is higher than ocean if data includes ocean, 
    # or just let data plot over land)
    mesh = data_array.plot.pcolormesh(
        ax=ax, 
        transform=ccrs.PlateCarree(),
        cmap=cmap,
        vmin=vmin, 
        vmax=vmax,
        add_colorbar=False,
        zorder=2
    )
    
    # Add colorbar
    cbar = plt.colorbar(mesh, ax=ax, orientation='horizontal', pad=0.05, shrink=0.8)
    cbar.set_label('Anomaly Units')
    
    ax.set_title(title, fontsize=14)
    
    # Set gridlines
    gl = ax.gridlines(draw_labels=True, linewidth=0.5, color='gray', alpha=0.5, linestyle='--')
    gl.top_labels = False
    gl.right_labels = False
    
    output_path = os.path.join(output_dir, output_name)
    plt.savefig(output_path, dpi=300, bbox_inches='tight')
    plt.savefig(output_path.replace('.png', '.pdf'), bbox_inches='tight')
    plt.close()
```

## Agent Best Practices

1. **Symmetric Colormaps:** Always set `vmin` and `vmax` symmetrically for anomaly maps (centered on zero) using colormaps like `RdBu_r` (for precip) or `RdYlGn` (for SPI).
2. **Quality:** Save outputs at 300 DPI to `Figures/` as both PNG and PDF.
3. **Cartography:** Include a North arrow or scale bar for specific regional maps when requested, and always handle projections correctly.
