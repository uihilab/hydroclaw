from pathlib import Path
import numpy as np
import pandas as pd
import rasterio
from rasterio.warp import calculate_default_transform, reproject, Resampling
from rasterio.transform import array_bounds
import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
from matplotlib.ticker import MaxNLocator
from hydro_style import apply_publication_style, finalize_figure, show, label

p = inputs()
threshold = float(p.get('threshold', 0.1))
def depth_file(value):
    f = Path(value)
    if f.is_dir():
        f = f / 'max_depth_m.tif'
    if not f.is_file():
        raise FileNotFoundError(f)
    return f

sources = [depth_file(p[k]) for k in ('low_file', 'file', 'high_file')]
names = ['Low roughness (n = 0.025)', 'Baseline (n = 0.035)', 'High roughness (n = 0.050)']
arrays = []
with rasterio.open(sources[1]) as ref:
    if ref.crs is None:
        raise ValueError('Depth raster has no CRS')
    # Keep the complete source footprint and a common geographic display grid.
    transform, width, height = calculate_default_transform(ref.crs, 'EPSG:4326', ref.width, ref.height, *ref.bounds)
    bounds = array_bounds(height, width, transform)
rows = []
for name, source in zip(names, sources):
    with rasterio.open(source) as ds:
        a = ds.read(1, masked=True).astype(float).filled(np.nan)
        valid = np.isfinite(a) & (a >= 0)
        wet = valid & (a >= threshold)
        # Equal-area reprojection for area statistics; never treat angular cells as metres.
        at, aw, ah = calculate_default_transform(ds.crs, 'EPSG:5070', ds.width, ds.height, *ds.bounds)
        wet_area = np.zeros((ah, aw), dtype='uint8')
        reproject(wet.astype('uint8'), wet_area, src_transform=ds.transform, src_crs=ds.crs,
                  dst_transform=at, dst_crs='EPSG:5070', resampling=Resampling.nearest)
        area_km2 = float(wet_area.sum()) * abs(at.a * at.e - at.b * at.d) / 1e6
        rows.append({'scenario': name, label('Inundated area', 'area'):
                     float(show(area_km2, 'area')),
                     'maximum_depth_display_units': float(show(np.nanmax(a[valid]), 'water_depth')),
                     'mean_inundated_depth_display_units': float(show(np.mean(a[wet]), 'water_depth')) if wet.any() else np.nan})
        dest = np.full((height, width), np.nan, dtype='float32')
        reproject(np.where(valid, a, np.nan), dest, src_transform=ds.transform, src_crs=ds.crs,
                  src_nodata=np.nan, dst_transform=transform, dst_crs='EPSG:4326',
                  dst_nodata=np.nan, resampling=Resampling.nearest)
        arrays.append(np.ma.masked_invalid(np.where(dest >= threshold, show(dest, 'water_depth'), np.nan)))

apply_publication_style()
fig = plt.figure(figsize=(15, 5.5))
gs = fig.add_gridspec(1, 3, left=0.075, right=0.865, bottom=0.19, top=0.94, wspace=0.09)
axes = []
finite_max = [float(a.max()) for a in arrays if a.count()]
norm = Normalize(vmin=0, vmax=max(finite_max) if finite_max else 1)
west, south, east, north = bounds
for i, (name, a) in enumerate(zip(names, arrays)):
    ax = fig.add_subplot(gs[0, i], sharex=axes[0] if axes else None, sharey=axes[0] if axes else None)
    axes.append(ax)
    image = ax.imshow(a, extent=(west, east, south, north), origin='upper',
                      cmap='viridis', norm=norm, interpolation='nearest', aspect=1 / np.cos(np.deg2rad((south+north)/2)))
    ax.set_xlim(west, east)
    ax.set_ylim(south, north)
    ax.set_xlabel('Longitude (°E)', labelpad=10)
    if i == 0:
        ax.set_ylabel('Latitude (°N)', labelpad=10)
    else:
        ax.tick_params(labelleft=False)
    ax.xaxis.set_major_locator(MaxNLocator(nbins=3))
    ax.yaxis.set_major_locator(MaxNLocator(nbins=4))
    ax.ticklabel_format(useOffset=False, style='plain', axis='both')
    ax.text(0.03, 0.97, name, transform=ax.transAxes, ha='left', va='top',
            fontsize=9, bbox={'facecolor':'white', 'edgecolor':'none', 'alpha':0.85})
cax = fig.add_axes([0.90, 0.27, 0.015, 0.56])
cb = fig.colorbar(image, cax=cax)
cb.set_label(label('Maximum depth', 'water_depth'), labelpad=10)
figure = out('maximum_depth_sensitivity.png')
finalize_figure(fig, figure)
plt.close(fig)
table = pd.DataFrame(rows)
table = table.rename(columns={'maximum_depth_display_units':label('Maximum depth', 'water_depth'),
                             'mean_inundated_depth_display_units':label('Mean inundated depth', 'water_depth')})
table.to_csv(out('extent_depth_comparison.csv'), index=False)
complete({'figure':str(figure), 'path':str(figure), 'table':str(out('extent_depth_comparison.csv'))})
