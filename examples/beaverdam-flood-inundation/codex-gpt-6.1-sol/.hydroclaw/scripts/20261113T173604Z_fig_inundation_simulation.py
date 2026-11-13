import os
import numpy as np
import pandas as pd
import rasterio
from pyproj import Transformer
import matplotlib.pyplot as plt
from matplotlib.colors import LightSource, ListedColormap
from matplotlib.lines import Line2D
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label, allow_zoom

inp = inputs()
dem_file = inp.get("dem_file")
marks_file = inp.get("marks_file")
sim_base = inp.get("sim_base") or inp.get("file")
sim_low = inp.get("sim_low") or inp.get("low_file")
sim_high = inp.get("sim_high") or inp.get("high_file")
thresh_m = float(inp.get("threshold", 0.1))

if not dem_file or not os.path.exists(dem_file):
    fail("Missing DEM file for spatial inundation map")
if not sim_base or not os.path.exists(sim_base):
    fail("Missing baseline inundation output")

def sim_dir_of(p):
    return p if os.path.isdir(p) else os.path.dirname(p)

base_dir = sim_dir_of(sim_base)
low_dir = sim_dir_of(sim_low) if sim_low else base_dir
high_dir = sim_dir_of(sim_high) if sim_high else base_dir

with rasterio.open(os.path.join(base_dir, "max_depth_m.tif")) as src:
    h_base = np.nan_to_num(src.read(1).astype(float), nan=0.0)
    transform = src.transform
    crs = src.crs
    ny, nx = h_base.shape

with rasterio.open(os.path.join(low_dir, "max_depth_m.tif")) as src:
    h_low = np.nan_to_num(src.read(1).astype(float), nan=0.0)

with rasterio.open(os.path.join(high_dir, "max_depth_m.tif")) as src:
    h_high = np.nan_to_num(src.read(1).astype(float), nan=0.0)

with rasterio.open(os.path.join(base_dir, "arrival_time_h.tif")) as src:
    t_arr = src.read(1).astype(float)
    if src.nodata is not None:
        t_arr[t_arr == src.nodata] = np.nan
    t_arr[t_arr < 0] = np.nan

with rasterio.open(dem_file) as src_dem:
    dem_raw = src_dem.read(1).astype(float)
    dem_raw[dem_raw < -100] = np.nan
    if dem_raw.shape != (ny, nx):
        from scipy.ndimage import zoom
        dem = zoom(np.nan_to_num(dem_raw, nan=np.nanmedian(dem_raw)), (ny / dem_raw.shape[0], nx / dem_raw.shape[1]), order=1)
    else:
        dem = np.nan_to_num(dem_raw, nan=np.nanmedian(dem_raw))

cols, rows = np.meshgrid(np.arange(nx), np.arange(ny))
xs, ys = rasterio.transform.xy(transform, rows, cols)
xs = np.array(xs).reshape(ny, nx)
ys = np.array(ys).reshape(ny, nx)
to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
lons, lats = to_ll.transform(xs, ys)
lon_1d = lons[0, :]
lat_1d = lats[:, 0]

wet_any = (h_high >= thresh_m) | (h_base >= thresh_m) | (h_low >= thresh_m)
if not np.any(wet_any):
    fail("No inundated cells >= threshold")

wet_r, wet_c = np.where(wet_any)
r0 = max(0, int(wet_r.min()) - 18)
r1 = min(ny, int(wet_r.max()) + 18)
c0 = max(0, int(wet_c.min()) - 18)
c1 = min(nx, int(wet_c.max()) + 18)

lon_sub = lon_1d[c0:c1]
lat_sub = lat_1d[r0:r1]
dem_sub = dem[r0:r1, c0:c1]
hb = h_base[r0:r1, c0:c1]
hl = h_low[r0:r1, c0:c1]
hh = h_high[r0:r1, c0:c1]
ta = t_arr[r0:r1, c0:c1]

ls = LightSource(azdeg=315, altdeg=45)
hs = ls.hillshade(dem_sub, vert_exag=2.5, dx=30.0, dy=30.0)
extent_sub = [float(lon_sub.min()), float(lon_sub.max()), float(lat_sub.min()), float(lat_sub.max())]

marks_df = pd.read_csv(marks_file) if (marks_file and os.path.exists(marks_file)) else pd.DataFrame()

# Cell area in km2 (30m x 30m = 900 m2 = 0.0009 km2)
cell_area_km2 = abs(transform.a * transform.e) / 1e6
area_low_km2 = float((h_low >= thresh_m).sum() * cell_area_km2)
area_base_km2 = float((h_base >= thresh_m).sum() * cell_area_km2)
area_high_km2 = float((h_high >= thresh_m).sum() * cell_area_km2)

# Critical Success Index (CSI / Jaccard overlap) vs baseline
inter_low = float(((h_low >= thresh_m) & (h_base >= thresh_m)).sum())
union_low = float(((h_low >= thresh_m) | (h_base >= thresh_m)).sum())
csi_low = inter_low / union_low if union_low > 0 else 1.0

inter_high = float(((h_high >= thresh_m) & (h_base >= thresh_m)).sum())
union_high = float(((h_high >= thresh_m) | (h_base >= thresh_m)).sum())
csi_high = inter_high / union_high if union_high > 0 else 1.0

vmax_ft = float(show(max(float(hh.max()), float(hb.max()), float(hl.max())), "water_depth"))
thresh_ft = float(show(thresh_m, "water_depth"))

apply_publication_style()
fig, axes = plt.subplots(2, 2, figsize=(11.8, 8.2), sharex=True, sharey=True)
fig.subplots_adjust(left=0.08, right=0.87, bottom=0.09, top=0.95, wspace=0.08, hspace=0.14)

scenarios = [
    (axes[0, 0], hl, f"a) Low roughness (n = 0.025) | Extent: {show(area_low_km2, 'area'):.2f} mi²"),
    (axes[0, 1], hb, f"b) Baseline (n = 0.035) | Extent: {show(area_base_km2, 'area'):.2f} mi²"),
    (axes[1, 0], hh, f"c) High roughness (n = 0.050) | Extent: {show(area_high_km2, 'area'):.2f} mi²"),
]

im_depth = None
for ax, h_arr, lbl_txt in scenarios:
    ax.imshow(hs, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.62)
    h_ft = show(h_arr, "water_depth")
    h_masked = np.ma.masked_less(h_ft, thresh_ft)
    im_depth = ax.imshow(h_masked, cmap="YlGnBu", vmin=0.0, vmax=vmax_ft, extent=extent_sub, origin="upper", aspect="auto", alpha=0.92)
    ax.contour(lon_sub, lat_sub, (h_arr >= thresh_m).astype(float), levels=[0.5], colors=["#08306b"], linewidths=1.0)
    if not marks_df.empty and "lon" in marks_df.columns:
        for _, mrow in marks_df.iterrows():
            mlon, mlat = float(mrow["lon"]), float(mrow["lat"])
            if extent_sub[0] - 0.005 <= mlon <= extent_sub[1] + 0.005 and extent_sub[2] - 0.005 <= mlat <= extent_sub[3] + 0.005:
                ax.scatter([mlon], [mlat], marker="^", s=65, color=PALETTE["red_strong"], edgecolors="black", linewidths=0.7, zorder=10)
                if "Baseline" in lbl_txt:
                    st_ft = mrow.get("peak_stage_ft", np.nan)
                    tag = f"USGS {mrow['site']}\nMark: {st_ft:.1f} ft" if pd.notna(st_ft) else f"USGS {mrow['site']}"
                    ax.annotate(tag, xy=(mlon, mlat), xytext=(5, -18), textcoords="offset points", fontsize=7.0, fontweight="bold",
                                bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor=PALETTE["red_strong"], lw=0.6), zorder=11)
    ax.set_xlim(extent_sub[0], extent_sub[1])
    ax.set_ylim(extent_sub[2], extent_sub[3])
    allow_zoom(ax, "Zoom to active Beaverdam Creek flood corridor")
    ax.text(0.02, 0.94, lbl_txt, transform=ax.transAxes, ha="left", va="top", fontsize=8.0, fontweight="bold",
            bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"), zorder=12)

# Panel d: Flood-wave arrival time (h) + roughness extent agreement contours + XS transects
ax_d = axes[1, 1]
ax_d.imshow(hs, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.62)
ta_masked = np.ma.masked_where((hb < thresh_m) | ~np.isfinite(ta), ta)
im_arr = ax_d.imshow(ta_masked, cmap="plasma_r", vmin=0.0, vmax=12.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.90)
ax_d.contour(lon_sub, lat_sub, (hl >= thresh_m).astype(float), levels=[0.5], colors=[PALETTE["blue_main"]], linewidths=0.9, linestyles="-")
ax_d.contour(lon_sub, lat_sub, (hh >= thresh_m).astype(float), levels=[0.5], colors=[PALETTE["red_strong"]], linewidths=0.9, linestyles="--")

if not marks_df.empty and "lon" in marks_df.columns:
    for _, mrow in marks_df.iterrows():
        mlon, mlat = float(mrow["lon"]), float(mrow["lat"])
        if extent_sub[0] - 0.005 <= mlon <= extent_sub[1] + 0.005 and extent_sub[2] - 0.005 <= mlat <= extent_sub[3] + 0.005:
            ax_d.scatter([mlon], [mlat], marker="^", s=65, color=PALETTE["red_strong"], edgecolors="black", linewidths=0.7, zorder=10)

ax_d.set_xlim(extent_sub[0], extent_sub[1])
ax_d.set_ylim(extent_sub[2], extent_sub[3])
allow_zoom(ax_d, "Zoom to active Beaverdam Creek flood corridor")
ax_d.text(0.02, 0.94, "d) Wave arrival time (h) & extent bounds (n = 0.025 vs 0.050)", transform=ax_d.transAxes,
          ha="left", va="top", fontsize=8.0, fontweight="bold",
          bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"), zorder=12)

legend_elems = [
    Line2D([0], [0], color=PALETTE["blue_main"], lw=1.2, ls="-", label="n = 0.025 extent"),
    Line2D([0], [0], color=PALETTE["red_strong"], lw=1.2, ls="--", label="n = 0.050 extent"),
    Line2D([0], [0], marker="^", color="w", markerfacecolor=PALETTE["red_strong"], markeredgecolor="k", markersize=7, label="USGS gage mark")
]
ax_d.legend(handles=legend_elems, loc="lower left", fontsize=7.0, frameon=True, facecolor="white", framealpha=0.88)

axes[0, 0].set_ylabel("Latitude (°N)")
axes[1, 0].set_ylabel("Latitude (°N)")
axes[1, 0].set_xlabel("Longitude (°E)")
axes[1, 1].set_xlabel("Longitude (°E)")

cax1 = fig.add_axes([0.885, 0.54, 0.018, 0.39])
cb1 = fig.colorbar(im_depth, cax=cax1)
cb1.set_label(label("Maximum water depth", "water_depth"))

cax2 = fig.add_axes([0.885, 0.10, 0.018, 0.38])
cb2 = fig.colorbar(im_arr, cax=cax2)
cb2.set_label("Wave arrival time (h)")

out_png = out("maximum_depth_sensitivity.png")
finalize_figure(fig, out_png)

metrics_df = pd.DataFrame([
    {"scenario": "low_roughness", "manning_n": 0.025, "extent_km2": round(area_low_km2, 4), "extent_mi2": round(float(show(area_low_km2, "area")), 4),
     "max_depth_m": round(float(h_low.max()), 3), "max_depth_ft": round(float(show(h_low.max(), "water_depth")), 2), "csi_vs_baseline": round(csi_low, 4)},
    {"scenario": "baseline", "manning_n": 0.035, "extent_km2": round(area_base_km2, 4), "extent_mi2": round(float(show(area_base_km2, "area")), 4),
     "max_depth_m": round(float(h_base.max()), 3), "max_depth_ft": round(float(show(h_base.max(), "water_depth")), 2), "csi_vs_baseline": 1.0},
    {"scenario": "high_roughness", "manning_n": 0.050, "extent_km2": round(area_high_km2, 4), "extent_mi2": round(float(show(area_high_km2, "area")), 4),
     "max_depth_m": round(float(h_high.max()), 3), "max_depth_ft": round(float(show(h_high.max(), "water_depth")), 2), "csi_vs_baseline": round(csi_high, 4)}
])
metrics_csv = out("extent_sensitivity_metrics.csv")
metrics_df.to_csv(metrics_csv, index=False)

complete({
    "output_file": out_png,
    "metrics_csv": metrics_csv,
    "extent_low_km2": round(area_low_km2, 4),
    "extent_base_km2": round(area_base_km2, 4),
    "extent_high_km2": round(area_high_km2, 4),
    "extent_low_mi2": round(float(show(area_low_km2, "area")), 4),
    "extent_base_mi2": round(float(show(area_base_km2, "area")), 4),
    "extent_high_mi2": round(float(show(area_high_km2, "area")), 4),
    "csi_low_vs_base": round(csi_low, 4),
    "csi_high_vs_base": round(csi_high, 4)
})
