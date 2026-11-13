import os
import json
import numpy as np
import pandas as pd
import rasterio
from rasterio.warp import reproject, Resampling
from pyproj import Transformer
import matplotlib.pyplot as plt
from matplotlib.colors import LightSource
from matplotlib.lines import Line2D
from hydro_style import apply_publication_style, finalize_figure, PALETTE, show, label, allow_zoom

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

C_BLUE = PALETTE.get("blue_main", "#0072B2")
C_RED = PALETTE.get("red_strong", "#D55E00")
C_NAVY = "#08306B"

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

with rasterio.open(os.path.join(base_dir, "max_velocity_m_s.tif")) as src:
    v_base = np.nan_to_num(src.read(1).astype(float), nan=0.0)
    v_base[v_base < 0] = 0.0

dem = np.full((ny, nx), np.nan, dtype=float)
with rasterio.open(dem_file) as src_dem:
    reproject(
        source=rasterio.band(src_dem, 1),
        destination=dem,
        src_transform=src_dem.transform,
        src_crs=src_dem.crs,
        dst_transform=transform,
        dst_crs=crs,
        resampling=Resampling.bilinear,
    )
dem[dem < -100] = np.nan
dem = np.nan_to_num(dem, nan=float(np.nanmedian(dem)))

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
r0 = max(0, int(wet_r.min()) - 16)
r1 = min(ny, int(wet_r.max()) + 16)
c0 = max(0, int(wet_c.min()) - 16)
c1 = min(nx, int(wet_c.max()) + 16)

lon_sub = lon_1d[c0:c1]
lat_sub = lat_1d[r0:r1]
dem_sub = dem[r0:r1, c0:c1]
hb = h_base[r0:r1, c0:c1]
hl = h_low[r0:r1, c0:c1]
hh = h_high[r0:r1, c0:c1]
vb = v_base[r0:r1, c0:c1]

ls = LightSource(azdeg=315, altdeg=45)
hs = ls.hillshade(dem_sub, vert_exag=2.5, dx=30.0, dy=30.0)
extent_sub = [float(lon_sub.min()), float(lon_sub.max()), float(lat_sub.min()), float(lat_sub.max())]

marks_list = []
if marks_file and os.path.exists(marks_file):
    marks_json = os.path.join(os.path.dirname(marks_file), "surface_water_marks.json")
    if os.path.exists(marks_json):
        with open(marks_json, "r", encoding="utf-8") as f:
            marks_list = json.load(f).get("sites", [])

cell_area_km2 = abs(transform.a * transform.e) / 1e6
area_low_km2 = float((h_low >= thresh_m).sum() * cell_area_km2)
area_base_km2 = float((h_base >= thresh_m).sum() * cell_area_km2)
area_high_km2 = float((h_high >= thresh_m).sum() * cell_area_km2)

inter_low = float(((h_low >= thresh_m) & (h_base >= thresh_m)).sum())
union_low = float(((h_low >= thresh_m) | (h_base >= thresh_m)).sum())
csi_low = inter_low / union_low if union_low > 0 else 1.0

inter_high = float(((h_high >= thresh_m) & (h_base >= thresh_m)).sum())
union_high = float(((h_high >= thresh_m) | (h_base >= thresh_m)).sum())
csi_high = inter_high / union_high if union_high > 0 else 1.0

vmax_ft = float(show(max(float(hh.max()), float(hb.max()), float(hl.max())), "water_depth"))
thresh_ft = float(show(thresh_m, "water_depth"))

apply_publication_style()
fig = plt.figure(figsize=(12.2, 8.2))
gs = fig.add_gridspec(2, 3, width_ratios=[1.0, 1.0, 0.045], wspace=0.14, hspace=0.22)
ax00 = fig.add_subplot(gs[0, 0])
ax01 = fig.add_subplot(gs[0, 1])
ax10 = fig.add_subplot(gs[1, 0])
ax11 = fig.add_subplot(gs[1, 1])
cax1 = fig.add_subplot(gs[0, 2])
cax2 = fig.add_subplot(gs[1, 2])

scenarios = [
    (ax00, hl, f"a) Low roughness (n = 0.025) | Extent: {show(area_low_km2, 'area'):.2f} mi²", False, True),
    (ax01, hb, f"b) Baseline (n = 0.035) | Extent: {show(area_base_km2, 'area'):.2f} mi²", False, False),
    (ax10, hh, f"c) High roughness (n = 0.050) | Extent: {show(area_high_km2, 'area'):.2f} mi²", True, True),
]

im_depth = None
for ax, h_arr, lbl_txt, show_x, show_y in scenarios:
    ax.imshow(hs, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.65)
    h_ft = show(h_arr, "water_depth")
    h_masked = np.ma.masked_less(h_ft, thresh_ft)
    im_depth = ax.imshow(h_masked, cmap="YlGnBu", vmin=0.0, vmax=vmax_ft, extent=extent_sub, origin="upper", aspect="auto", alpha=0.92)
    ax.contour(lon_sub, lat_sub, (h_arr >= thresh_m).astype(float), levels=[0.5], colors=[C_NAVY], linewidths=1.0)
    for mrow in marks_list:
        mlon, mlat = float(mrow.get("lon", np.nan)), float(mrow.get("lat", np.nan))
        if extent_sub[0] - 0.005 <= mlon <= extent_sub[1] + 0.005 and extent_sub[2] - 0.005 <= mlat <= extent_sub[3] + 0.005:
            ax.scatter([mlon], [mlat], marker="^", s=68, color=C_RED, edgecolors="black", linewidths=0.7, zorder=10)
            if "Baseline" in lbl_txt:
                st_ft = mrow.get("peak_stage_ft")
                wse_ft = mrow.get("peak_wse_ft_navd88")
                tag = f"USGS {mrow['site']}\nMark: {st_ft:.2f} ft ({wse_ft:.1f} ft)" if st_ft is not None else f"USGS {mrow['site']}"
                ax.annotate(tag, xy=(mlon, mlat), xytext=(6, -20), textcoords="offset points", fontsize=7.0, fontweight="bold",
                            bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.90, edgecolor=C_RED, lw=0.6), zorder=11)
    ax.set_xlim(extent_sub[0], extent_sub[1])
    ax.set_ylim(extent_sub[2], extent_sub[3])
    ax.xaxis.set_major_locator(plt.MaxNLocator(4))
    ax.yaxis.set_major_locator(plt.MaxNLocator(4))
    allow_zoom(ax, "Zoom to active Beaverdam Creek flood corridor")
    if show_x:
        ax.set_xlabel("Longitude (°E)")
    else:
        ax.tick_params(labelbottom=False)
    if show_y:
        ax.set_ylabel("Latitude (°N)")
    else:
        ax.tick_params(labelleft=False)
    ax.text(0.02, 0.94, lbl_txt, transform=ax.transAxes, ha="left", va="top", fontsize=8.0, fontweight="bold",
            bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"), zorder=12)

# Panel d: Gridded Peak Flood Velocity (ft/s) + extent bounds (n = 0.025 vs 0.050)
ax11.imshow(hs, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.65)
vb_fps = show(vb, "velocity")
vb_masked = np.ma.masked_where(hb < thresh_m, vb_fps)
vmax_vel_fps = float(np.nanpercentile(vb_fps[hb >= thresh_m], 99)) if np.any(hb >= thresh_m) else 10.0
im_vel = ax11.imshow(vb_masked, cmap="magma_r", vmin=0.0, vmax=max(vmax_vel_fps, 6.0), extent=extent_sub, origin="upper", aspect="auto", alpha=0.92)
ax11.contour(lon_sub, lat_sub, (hl >= thresh_m).astype(float), levels=[0.5], colors=[C_BLUE], linewidths=0.9, linestyles="-")
ax11.contour(lon_sub, lat_sub, (hh >= thresh_m).astype(float), levels=[0.5], colors=[C_RED], linewidths=0.9, linestyles="--")

for mrow in marks_list:
    mlon, mlat = float(mrow.get("lon", np.nan)), float(mrow.get("lat", np.nan))
    if extent_sub[0] - 0.005 <= mlon <= extent_sub[1] + 0.005 and extent_sub[2] - 0.005 <= mlat <= extent_sub[3] + 0.005:
        ax11.scatter([mlon], [mlat], marker="^", s=68, color=C_RED, edgecolors="black", linewidths=0.7, zorder=10)

ax11.set_xlim(extent_sub[0], extent_sub[1])
ax11.set_ylim(extent_sub[2], extent_sub[3])
ax11.xaxis.set_major_locator(plt.MaxNLocator(4))
ax11.yaxis.set_major_locator(plt.MaxNLocator(4))
allow_zoom(ax11, "Zoom to active Beaverdam Creek flood corridor")
ax11.set_xlabel("Longitude (°E)")
ax11.tick_params(labelleft=False)
ax11.text(0.02, 0.94, "d) Peak flood velocity (ft/s) & extent bounds (n = 0.025–0.050)", transform=ax11.transAxes,
          ha="left", va="top", fontsize=8.0, fontweight="bold",
          bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"), zorder=12)

legend_elems = [
    Line2D([0], [0], color=C_BLUE, lw=1.2, ls="-", label="n = 0.025 extent"),
    Line2D([0], [0], color=C_RED, lw=1.2, ls="--", label="n = 0.050 extent"),
    Line2D([0], [0], marker="^", color="w", markerfacecolor=C_RED, markeredgecolor="k", markersize=7, label="USGS 01643880 mark")
]
ax11.legend(handles=legend_elems, loc="lower left", fontsize=7.0, frameon=True, facecolor="white", framealpha=0.90)

cb1 = fig.colorbar(im_depth, cax=cax1)
cb1.set_label(label("Maximum water depth", "water_depth"))

cb2 = fig.colorbar(im_vel, cax=cax2)
cb2.set_label(label("Peak flood velocity", "velocity"))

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
