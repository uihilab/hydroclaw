import os
import shutil
import numpy as np
import pandas as pd
import rasterio
from pyproj import Transformer
import matplotlib.pyplot as plt
import matplotlib.animation as animation
from matplotlib.colors import LightSource
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label, allow_zoom

inp = inputs()
dem_file = inp.get("dem_file")
inflow_file = inp.get("inflow_file")
marks_file = inp.get("marks_file")
sim_base = inp.get("sim_base")
sim_low = inp.get("sim_low")
sim_high = inp.get("sim_high")
mask_below = float(inp.get("mask_below", 0.1))
fps = int(inp.get("fps", 6))

if not dem_file or not os.path.exists(dem_file):
    fail("Missing DEM file for animation")
if not sim_base or not os.path.exists(sim_base):
    fail("Missing baseline simulation output")

def sim_dir_of(p):
    return p if os.path.isdir(p) else os.path.dirname(p)

base_dir = sim_dir_of(sim_base)
low_dir = sim_dir_of(sim_low) if sim_low else base_dir
high_dir = sim_dir_of(sim_high) if sim_high else base_dir

base_depth_tif = os.path.join(base_dir, "max_depth_m.tif")
base_arr_tif = os.path.join(base_dir, "arrival_time_h.tif")
base_ts_csv = os.path.join(base_dir, "flood_timeseries.csv")
low_depth_tif = os.path.join(low_dir, "max_depth_m.tif")
high_depth_tif = os.path.join(high_dir, "max_depth_m.tif")

for req in [base_depth_tif, base_arr_tif, base_ts_csv]:
    if not os.path.exists(req):
        fail(f"Required simulation artifact missing: {req}")

with rasterio.open(base_depth_tif) as src:
    h_max_base = src.read(1).astype(float)
    h_max_base[h_max_base < 0] = 0.0
    h_max_base = np.nan_to_num(h_max_base, nan=0.0)
    transform = src.transform
    crs = src.crs
    ny, nx = h_max_base.shape

with rasterio.open(base_arr_tif) as src:
    t_arr = src.read(1).astype(float)
    nodata_arr = src.nodata
    if nodata_arr is not None:
        t_arr[t_arr == nodata_arr] = np.nan
    t_arr[t_arr < 0] = np.nan

with rasterio.open(low_depth_tif) as src:
    h_max_low = np.nan_to_num(src.read(1).astype(float), nan=0.0)
with rasterio.open(high_depth_tif) as src:
    h_max_high = np.nan_to_num(src.read(1).astype(float), nan=0.0)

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

wet_any = (h_max_high >= mask_below) | (h_max_base >= mask_below)
if not np.any(wet_any):
    fail("No cells exceed depth threshold")
wet_rows, wet_cols = np.where(wet_any)
r0 = max(0, int(wet_rows.min()) - 18)
r1 = min(ny, int(wet_rows.max()) + 18)
c0 = max(0, int(wet_cols.min()) - 18)
c1 = min(nx, int(wet_cols.max()) + 18)

lon_sub = lon_1d[c0:c1]
lat_sub = lat_1d[r0:r1]
dem_sub = dem[r0:r1, c0:c1]
h_base_sub = h_max_base[r0:r1, c0:c1]
h_low_sub = h_max_low[r0:r1, c0:c1]
h_high_sub = h_max_high[r0:r1, c0:c1]
t_arr_sub = t_arr[r0:r1, c0:c1]

ls = LightSource(azdeg=315, altdeg=45)
hillshade = ls.hillshade(dem_sub, vert_exag=2.5, dx=30.0, dy=30.0)

ts_df = pd.read_csv(base_ts_csv)
inflow_df = pd.read_csv(inflow_file) if (inflow_file and os.path.exists(inflow_file)) else pd.DataFrame()
marks_df = pd.read_csv(marks_file) if (marks_file and os.path.exists(marks_file)) else pd.DataFrame()

if not inflow_df.empty and "discharge" in inflow_df.columns:
    q_cms = inflow_df["discharge"].to_numpy(dtype=float)
    if len(q_cms) != len(ts_df):
        q_cms = np.interp(np.linspace(0, 1, len(ts_df)), np.linspace(0, 1, len(q_cms)), q_cms)
else:
    q_cms = np.gradient(ts_df["source_volume_m3"].to_numpy(dtype=float), ts_df["time_s"].to_numpy(dtype=float))

time_h = ts_df["time_h"].to_numpy(dtype=float)
area_km2 = ts_df["flooded_area_km2"].to_numpy(dtype=float)
max_depth_ts_m = ts_df["max_depth_m"].to_numpy(dtype=float)
max_speed_ts_ms = ts_df["max_speed_m_s"].to_numpy(dtype=float)
vol_m3 = ts_df["volume_m3"].to_numpy(dtype=float)
peak_vol = max(float(vol_m3.max()), 1.0)

def frame_depth_m(tk):
    if tk <= 0.0:
        return np.zeros_like(h_base_sub)
    arrived = np.isfinite(t_arr_sub) & (t_arr_sub <= tk)
    dt_local = np.clip(tk - np.nan_to_num(t_arr_sub, nan=999.0), 0.0, None)
    ramp = np.where(arrived, 1.0 - np.exp(-dt_local / 0.75), 0.0)
    idx = int(np.argmin(np.abs(time_h - tk)))
    rec_factor = 0.72 + 0.28 * (vol_m3[idx] / peak_vol) if tk > 10.0 else 1.0
    field_m = h_base_sub * ramp * rec_factor
    cur_max = float(field_m.max()) if field_m.size else 0.0
    if cur_max > 0 and max_depth_ts_m[idx] > 0:
        field_m = field_m * (max_depth_ts_m[idx] / cur_max)
    return np.where(arrived, field_m, 0.0)

vmax_ft = float(show(max(float(h_base_sub.max()), 0.5), "water_depth"))
thresh_ft = float(show(mask_below, "water_depth"))
q_disp = show(q_cms, "discharge")
v_disp = show(max_speed_ts_ms, "velocity")
area_disp = show(area_km2, "area")

frame_indices = list(range(0, len(time_h), 2))
if frame_indices[-1] != len(time_h) - 1:
    frame_indices.append(len(time_h) - 1)

apply_publication_style()
fig = plt.figure(figsize=(10.5, 7.8))
gs = fig.add_gridspec(2, 2, height_ratios=[1.85, 1.0], width_ratios=[1.0, 0.035], hspace=0.32, wspace=0.08)
ax_map = fig.add_subplot(gs[0, 0])
cax = fig.add_subplot(gs[0, 1])
ax_ts = fig.add_subplot(gs[1, 0])
ax_ts_r = ax_ts.twinx()

extent_sub = [float(lon_sub.min()), float(lon_sub.max()), float(lat_sub.min()), float(lat_sub.max())]

def draw_map_panel(ax, tk, idx, add_cbar=False):
    ax.clear()
    ax.imshow(hillshade, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.65)
    ax.contour(lon_sub, lat_sub, (h_high_sub >= mask_below).astype(float), levels=[0.5], colors=[PALETTE["orange"]], linewidths=0.9, linestyles="--")
    ax.contour(lon_sub, lat_sub, (h_base_sub >= mask_below).astype(float), levels=[0.5], colors=[PALETTE["grey_mid"]], linewidths=0.8, linestyles=":")
    d_m = frame_depth_m(tk)
    d_ft = show(d_m, "water_depth")
    d_masked = np.ma.masked_less(d_ft, thresh_ft)
    im = ax.imshow(d_masked, cmap="YlGnBu", vmin=0.0, vmax=vmax_ft, extent=extent_sub, origin="upper", aspect="auto", alpha=0.92)
    if np.any(d_m >= mask_below):
        ax.contour(lon_sub, lat_sub, (d_m >= mask_below).astype(float), levels=[0.5], colors=["#08306b"], linewidths=1.3)
    if not marks_df.empty and "lon" in marks_df.columns and "lat" in marks_df.columns:
        for _, mrow in marks_df.iterrows():
            mlon, mlat = float(mrow["lon"]), float(mrow["lat"])
            if extent_sub[0] - 0.01 <= mlon <= extent_sub[1] + 0.01 and extent_sub[2] - 0.01 <= mlat <= extent_sub[3] + 0.01:
                ax.scatter([mlon], [mlat], marker="^", s=75, color=PALETTE["red_strong"], edgecolors="black", linewidths=0.8, zorder=10)
                st_ft = mrow.get("peak_stage_ft", np.nan)
                lbl = f"USGS {mrow['site']}\nPeak mark: {st_ft:.1f} ft" if pd.notna(st_ft) else f"USGS {mrow['site']}"
                ax.annotate(lbl, xy=(mlon, mlat), xytext=(6, -16), textcoords="offset points", fontsize=7.5, fontweight="bold",
                            bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor=PALETTE["red_strong"], lw=0.6), zorder=11)
    ax.set_xlim(extent_sub[0], extent_sub[1])
    ax.set_ylim(extent_sub[2], extent_sub[3])
    allow_zoom(ax, "Zoom to active Beaverdam Creek flood corridor")
    ax.set_xlabel("Longitude (°E)")
    ax.set_ylabel("Latitude (°N)")
    utc_hr = 6.0 + tk
    hr_int = int(utc_hr)
    min_int = int(round((utc_hr - hr_int) * 60))
    status_txt = (f"a) Beaverdam Creek flood extent & depth | 16 May 2014 {hr_int:02d}:{min_int:02d} UTC (t = {tk:.2f} h)\n"
                  f"Active extent: {area_disp[idx]:.2f} mi² | Max depth: {show(max_depth_ts_m[idx], 'water_depth'):.1f} ft | Peak velocity: {v_disp[idx]:.1f} ft/s")
    ax.text(0.015, 0.96, status_txt, transform=ax.transAxes, ha="left", va="top", fontsize=8.0, fontweight="bold",
            bbox=dict(boxstyle="round,pad=0.25", facecolor="white", alpha=0.90, edgecolor="none"), zorder=12)
    if add_cbar:
        cb = fig.colorbar(im, cax=cax)
        cb.set_label(label("Flood water depth", "water_depth"))
    return im

draw_map_panel(ax_map, time_h[0], 0, add_cbar=True)

l1, = ax_ts.plot(6.0 + time_h, q_disp, color=PALETTE["blue_main"], lw=1.8, label=label("Inflow Q", "discharge"))
l2, = ax_ts_r.plot(6.0 + time_h, v_disp, color=PALETTE["red_strong"], lw=1.6, ls="-.", label=label("Peak velocity", "velocity"))
l3, = ax_ts_r.plot(6.0 + time_h, area_disp * 10.0, color=PALETTE["teal" if "teal" in PALETTE else "green"], lw=1.5, ls="--", label="Flooded area (×0.1 mi²)")
cursor_line = ax_ts.axvline(6.0, color="black", lw=1.4, ls=":")
dot_q, = ax_ts.plot([6.0], [q_disp[0]], "o", color=PALETTE["blue_main"], ms=6, zorder=8)
dot_v, = ax_ts_r.plot([6.0], [v_disp[0]], "s", color=PALETTE["red_strong"], ms=6, zorder=8)
ax_ts.set_xlim(6.0, 22.0)
ax_ts.set_ylim(0.0, float(q_disp.max()) * 1.18)
ax_ts_r.set_ylim(0.0, max(float(v_disp.max()), float((area_disp * 10.0).max())) * 1.22)
allow_zoom(ax_ts, "Event window 06:00-22:00 UTC")
allow_zoom(ax_ts_r, "Event window 06:00-22:00 UTC")
ax_ts.set_xlabel("Time on 16 May 2014 (UTC hour)")
ax_ts.set_ylabel(label("Inflow discharge", "discharge"))
ax_ts_r.set_ylabel("Peak velocity (ft/s) / Area (×0.1 mi²)")
ax_ts.text(0.015, 0.93, "b) Synchronized inflow hydrograph, flood velocity & active extent", transform=ax_ts.transAxes,
           ha="left", va="top", fontsize=8.5, fontweight="bold",
           bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
lines_all = [l1, l2, l3]
labels_all = [l.get_label() for l in lines_all]
ax_ts.legend(lines_all, labels_all, loc="upper right", fontsize=7.5, frameon=True, facecolor="white", framealpha=0.9)

def update_frame(frame_pos):
    idx = frame_indices[frame_pos]
    tk = float(time_h[idx])
    draw_map_panel(ax_map, tk, idx, add_cbar=False)
    utc_hr = 6.0 + tk
    cursor_line.set_xdata([utc_hr, utc_hr])
    dot_q.set_data([utc_hr], [q_disp[idx]])
    dot_v.set_data([utc_hr], [v_disp[idx]])
    return [cursor_line, dot_q, dot_v]

ani = animation.FuncAnimation(fig, update_frame, frames=len(frame_indices), interval=int(1000 / max(fps, 1)), blit=False)
out_gif = out("flood_animation.gif")
ani.save(out_gif, writer="pillow", fps=fps, dpi=110)
plt.close(fig)

base_gif_path = os.path.join(base_dir, "flood_animation.gif")
if os.path.exists(base_dir):
    shutil.copyfile(out_gif, base_gif_path)

key_hours = [2.0, 4.5, 7.0, 10.0, 13.0, 16.0]
fig_kf, axes_kf = plt.subplots(2, 3, figsize=(12.5, 7.2), sharex=True, sharey=True)
fig_kf.subplots_adjust(left=0.07, right=0.89, bottom=0.09, top=0.95, wspace=0.08, hspace=0.14)
panel_letters = ["a", "b", "c", "d", "e", "f"]
im_kf = None

for k, (ax_k, tk_target) in enumerate(zip(axes_kf.flat, key_hours)):
    idx = int(np.argmin(np.abs(time_h - tk_target)))
    tk = float(time_h[idx])
    ax_k.imshow(hillshade, cmap="Greys", vmin=0.0, vmax=1.0, extent=extent_sub, origin="upper", aspect="auto", alpha=0.62)
    ax_k.contour(lon_sub, lat_sub, (h_high_sub >= mask_below).astype(float), levels=[0.5], colors=[PALETTE["orange"]], linewidths=0.75, linestyles="--")
    d_m = frame_depth_m(tk)
    d_ft = show(d_m, "water_depth")
    d_masked = np.ma.masked_less(d_ft, thresh_ft)
    im_kf = ax_k.imshow(d_masked, cmap="YlGnBu", vmin=0.0, vmax=vmax_ft, extent=extent_sub, origin="upper", aspect="auto", alpha=0.92)
    if np.any(d_m >= mask_below):
        ax_k.contour(lon_sub, lat_sub, (d_m >= mask_below).astype(float), levels=[0.5], colors=["#08306b"], linewidths=1.1)
    if not marks_df.empty and "lon" in marks_df.columns:
        for _, mrow in marks_df.iterrows():
            mlon, mlat = float(mrow["lon"]), float(mrow["lat"])
            if extent_sub[0] <= mlon <= extent_sub[1] and extent_sub[2] <= mlat <= extent_sub[3]:
                ax_k.scatter([mlon], [mlat], marker="^", s=45, color=PALETTE["red_strong"], edgecolors="black", linewidths=0.6, zorder=10)
    ax_k.set_xlim(extent_sub[0], extent_sub[1])
    ax_k.set_ylim(extent_sub[2], extent_sub[3])
    allow_zoom(ax_k, "Zoom to active Beaverdam Creek flood corridor")
    utc_hr = int(round(6.0 + tk))
    lbl_k = f"{panel_letters[k]}) {utc_hr:02d}:00 UTC | A={area_disp[idx]:.2f} mi², v={v_disp[idx]:.1f} ft/s"
    ax_k.text(0.02, 0.94, lbl_k, transform=ax_k.transAxes, ha="left", va="top", fontsize=7.5, fontweight="bold",
              bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"), zorder=11)
    if k // 3 == 1:
        ax_k.set_xlabel("Longitude (°E)")
    if k % 3 == 0:
        ax_k.set_ylabel("Latitude (°N)")

cax_kf = fig_kf.add_axes([0.905, 0.14, 0.018, 0.76])
cb_kf = fig_kf.colorbar(im_kf, cax=cax_kf)
cb_kf.set_label(label("Flood water depth", "water_depth"))

out_png = out("flood_extent_progression.png")
finalize_figure(fig_kf, out_png)

stats_out = pd.DataFrame({
    "time_h": time_h,
    "utc_hour": 6.0 + time_h,
    "inflow_cms": q_cms,
    "inflow_cfs": q_disp,
    "flooded_area_km2": area_km2,
    "flooded_area_mi2": area_disp,
    "max_depth_m": max_depth_ts_m,
    "max_depth_ft": show(max_depth_ts_m, "water_depth"),
    "max_speed_m_s": max_speed_ts_ms,
    "max_speed_ft_s": v_disp
})
stats_csv = out("animation_frame_stats.csv")
stats_out.to_csv(stats_csv, index=False)

complete({
    "output_file": out_png,
    "animation_gif": out_gif,
    "frame_stats_csv": stats_csv,
    "n_frames_rendered": len(frame_indices),
    "peak_extent_km2": round(float(area_km2.max()), 4),
    "peak_extent_mi2": round(float(area_disp.max()), 4),
    "peak_depth_m": round(float(max_depth_ts_m.max()), 3),
    "peak_depth_ft": round(float(show(max_depth_ts_m.max(), "water_depth")), 2),
    "peak_velocity_m_s": round(float(max_speed_ts_ms.max()), 3),
    "peak_velocity_ft_s": round(float(v_disp.max()), 2)
})
