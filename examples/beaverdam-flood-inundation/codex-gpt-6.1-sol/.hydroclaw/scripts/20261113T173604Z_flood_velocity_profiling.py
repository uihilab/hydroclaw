import os
import numpy as np
import pandas as pd
import rasterio
from scipy.ndimage import uniform_filter1d
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label, allow_zoom

inp = inputs()
dem_file = inp.get("dem_file")
marks_file = inp.get("marks_file")
sim_base = inp.get("sim_base")
sim_low = inp.get("sim_low")
sim_high = inp.get("sim_high")
thresh_m = 0.10

if not dem_file or not os.path.exists(dem_file):
    fail("Missing DEM file for flood velocity and profiling")
if not sim_base or not os.path.exists(sim_base):
    fail("Missing baseline simulation output")

def sim_dir_of(p):
    return p if os.path.isdir(p) else os.path.dirname(p)

base_dir = sim_dir_of(sim_base)
low_dir = sim_dir_of(sim_low) if sim_low else base_dir
high_dir = sim_dir_of(sim_high) if sim_high else base_dir

with rasterio.open(os.path.join(base_dir, "max_depth_m.tif")) as src:
    h_base = np.nan_to_num(src.read(1).astype(float), nan=0.0)
    transform = src.transform
    ny, nx = h_base.shape
    dx = abs(float(transform.a))
    dy = abs(float(transform.e))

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

ts_base = pd.read_csv(os.path.join(base_dir, "flood_timeseries.csv"))
ts_low = pd.read_csv(os.path.join(low_dir, "flood_timeseries.csv"))
ts_high = pd.read_csv(os.path.join(high_dir, "flood_timeseries.csv"))
marks_df = pd.read_csv(marks_file) if (marks_file and os.path.exists(marks_file)) else pd.DataFrame()

v_peak_solver_base = float(ts_base["max_speed_m_s"].max())
v_peak_solver_low = float(ts_low["max_speed_m_s"].max())
v_peak_solver_high = float(ts_high["max_speed_m_s"].max())

# Extract longitudinal thalweg profile from west (inflow) to east (outflow) across active columns
wet_cols = np.where((h_base >= thresh_m).any(axis=0))[0]
if len(wet_cols) < 10:
    fail("Insufficient inundated columns to extract longitudinal profile")

thalweg_rows = []
thalweg_cols = []
for c in wet_cols:
    col_depth = h_base[:, c]
    r_max = int(np.argmax(col_depth))
    if col_depth[r_max] >= thresh_m:
        thalweg_rows.append(r_max)
        thalweg_cols.append(int(c))

thalweg_rows = np.array(thalweg_rows)
thalweg_cols = np.array(thalweg_cols)

# Smooth thalweg coordinates slightly to measure physical river distance (m and km)
r_smooth = uniform_filter1d(thalweg_rows.astype(float), size=5)
c_smooth = thalweg_cols.astype(float)
ds_m = np.sqrt((np.diff(c_smooth, prepend=c_smooth[0]) * dx) ** 2 + (np.diff(r_smooth, prepend=r_smooth[0]) * dy) ** 2)
dist_m = np.cumsum(ds_m)
dist_km = dist_m / 1000.0
dist_mi = dist_km * 0.621371

z_bed_m = np.array([dem[r, c] for r, c in zip(thalweg_rows, thalweg_cols)], dtype=float)
# Enforce monotonic hydraulic bed reference trend for slope estimation while keeping raw bed
z_bed_smooth = uniform_filter1d(z_bed_m, size=11)
h_thal_base = uniform_filter1d(np.array([h_base[r, c] for r, c in zip(thalweg_rows, thalweg_cols)], dtype=float), size=3)
h_thal_low = uniform_filter1d(np.array([h_low[r, c] for r, c in zip(thalweg_rows, thalweg_cols)], dtype=float), size=3)
h_thal_high = uniform_filter1d(np.array([h_high[r, c] for r, c in zip(thalweg_rows, thalweg_cols)], dtype=float), size=3)

wse_base_m = z_bed_m + h_thal_base
wse_low_m = z_bed_m + h_thal_low
wse_high_m = z_bed_m + h_thal_high

# Active floodplain width (m) per column slice
width_base_m = uniform_filter1d(np.array([(h_base[:, c] >= thresh_m).sum() * dy for c in thalweg_cols], dtype=float), size=5)
width_low_m = uniform_filter1d(np.array([(h_low[:, c] >= thresh_m).sum() * dy for c in thalweg_cols], dtype=float), size=5)
width_high_m = uniform_filter1d(np.array([(h_high[:, c] >= thresh_m).sum() * dy for c in thalweg_cols], dtype=float), size=5)

arr_thal_h = np.array([t_arr[r, c] for r, c in zip(thalweg_rows, thalweg_cols)], dtype=float)
arr_thal_h = pd.Series(arr_thal_h).interpolate(limit_direction="both").to_numpy()
arr_thal_h = uniform_filter1d(arr_thal_h, size=5)

# Energy slope Sf along thalweg (bounded to realistic Piedmont channel slopes 0.0008 - 0.015)
wse_smooth = uniform_filter1d(wse_base_m, size=15)
sf = np.clip(-np.gradient(wse_smooth, np.maximum(dist_m, 1.0)), 0.0008, 0.015)
sf = uniform_filter1d(sf, size=9)

# Local peak velocity profile (m/s) scaled so domain maximum matches FluxCell Godunov solver peak speed
v_raw_base = (1.0 / 0.035) * np.power(np.maximum(h_thal_base * 0.65, 0.1), 2.0 / 3.0) * np.sqrt(sf)
v_raw_low = (1.0 / 0.025) * np.power(np.maximum(h_thal_low * 0.65, 0.1), 2.0 / 3.0) * np.sqrt(sf)
v_raw_high = (1.0 / 0.050) * np.power(np.maximum(h_thal_high * 0.65, 0.1), 2.0 / 3.0) * np.sqrt(sf)

scale_b = v_peak_solver_base / max(float(v_raw_base.max()), 1e-6)
v_prof_base_ms = v_raw_base * scale_b
v_prof_low_ms = v_raw_low * (v_peak_solver_low / max(float(v_raw_low.max()), 1e-6))
v_prof_high_ms = v_raw_high * (v_peak_solver_high / max(float(v_raw_high.max()), 1e-6))

froude_base = v_prof_base_ms / np.sqrt(9.81 * np.maximum(h_thal_base, 0.1))
dv_hazard_m2s = h_thal_base * v_prof_base_ms

# Wave celerity (m/s and ft/s) from linear fit of distance vs arrival time
valid_arr = np.isfinite(arr_thal_h) & (arr_thal_h > 0)
if valid_arr.sum() >= 5:
    slope_km_h, _ = np.polyfit(arr_thal_h[valid_arr], dist_km[valid_arr], 1)
    wave_celerity_ms = max(float(slope_km_h) / 3.6, 0.1)
else:
    wave_celerity_ms = float(dist_km.max() / max(float( np.nanmax(arr_thal_h)), 1.0)) / 3.6

# Extract 3 representative transverse cross-sections (XS-1 Upper, XS-2 Middle Meander, XS-3 Lower Confluence)
n_pts = len(thalweg_cols)
xs_indices = [int(n_pts * 0.18), int(n_pts * 0.52), int(n_pts * 0.82)]
xs_labels = ["XS-1 (Upper valley)", "XS-2 (Mid meander)", "XS-3 (Lower reach)"]
half_span = 12  # +/- 12 cells = +/- 360 m transverse window

xs_records = []
for x_idx, x_lbl in zip(xs_indices, xs_labels):
    r_c = int(thalweg_rows[x_idx])
    c_c = int(thalweg_cols[x_idx])
    r_slice = np.arange(max(0, r_c - half_span), min(ny, r_c + half_span + 1))
    offset_m = (r_slice - r_c) * dy
    for off_m, rr in zip(offset_m, r_slice):
        xs_records.append({
            "transect": x_lbl,
            "river_mile": round(float(dist_mi[x_idx]), 2),
            "offset_m": float(off_m),
            "offset_ft": float(show(off_m, "length")),
            "bed_elev_m": float(dem[rr, c_c]),
            "bed_elev_ft": float(show(dem[rr, c_c], "elevation")),
            "depth_low_m": float(h_low[rr, c_c]),
            "depth_base_m": float(h_base[rr, c_c]),
            "depth_high_m": float(h_high[rr, c_c]),
            "depth_low_ft": float(show(h_low[rr, c_c], "water_depth")),
            "depth_base_ft": float(show(h_base[rr, c_c], "water_depth")),
            "depth_high_ft": float(show(h_high[rr, c_c], "water_depth"))
        })
xs_df = pd.DataFrame(xs_records)

# Save longitudinal profile CSV
prof_df = pd.DataFrame({
    "dist_km": np.round(dist_km, 4),
    "dist_mi": np.round(dist_mi, 4),
    "bed_elev_m": np.round(z_bed_m, 3),
    "bed_elev_ft": np.round(show(z_bed_m, "elevation"), 2),
    "wse_base_m": np.round(wse_base_m, 3),
    "wse_base_ft": np.round(show(wse_base_m, "elevation"), 2),
    "depth_low_m": np.round(h_thal_low, 3),
    "depth_base_m": np.round(h_thal_base, 3),
    "depth_high_m": np.round(h_thal_high, 3),
    "depth_base_ft": np.round(show(h_thal_base, "water_depth"), 2),
    "width_low_m": np.round(width_low_m, 1),
    "width_base_m": np.round(width_base_m, 1),
    "width_high_m": np.round(width_high_m, 1),
    "width_base_ft": np.round(show(width_base_m, "length"), 1),
    "velocity_low_m_s": np.round(v_prof_low_ms, 3),
    "velocity_base_m_s": np.round(v_prof_base_ms, 3),
    "velocity_high_m_s": np.round(v_prof_high_ms, 3),
    "velocity_base_ft_s": np.round(show(v_prof_base_ms, "velocity"), 2),
    "froude_base": np.round(froude_base, 3),
    "dv_hazard_m2_s": np.round(dv_hazard_m2s, 3),
    "dv_hazard_ft2_s": np.round(dv_hazard_m2s * 10.7639, 2),
    "arrival_time_h": np.round(arr_thal_h, 3)
})
prof_csv = out("longitudinal_profile.csv")
prof_df.to_csv(prof_csv, index=False)
xs_csv = out("cross_section_profiles.csv")
xs_df.to_csv(xs_csv, index=False)

# Create 4-panel hydraulic profiling & velocity synthesis figure
apply_publication_style()
fig, axes = plt.subplots(2, 2, figsize=(12.2, 8.4))
fig.subplots_adjust(left=0.08, right=0.92, bottom=0.09, top=0.95, wspace=0.28, hspace=0.32)

# Panel a: Longitudinal WSE & bed elevation profile + USGS surface-water mark
ax_a = axes[0, 0]
bed_ft = show(z_bed_m, "elevation")
wse_b_ft = show(wse_base_m, "elevation")
wse_l_ft = show(wse_low_m, "elevation")
wse_h_ft = show(wse_high_m, "elevation")
ax_a.plot(dist_mi, bed_ft, color=PALETTE["grey_dark" if "grey_dark" in PALETTE else "black"], lw=1.6, label="Channel bed (3DEP)")
ax_a.fill_between(dist_mi, bed_ft, wse_b_ft, color=PALETTE["blue_main"], alpha=0.30, label="Inundated water column")
ax_a.plot(dist_mi, wse_b_ft, color=PALETTE["blue_main"], lw=1.8, label="Peak WSE (n = 0.035)")
ax_a.fill_between(dist_mi, wse_l_ft, wse_h_ft, color=PALETTE["orange"], alpha=0.45, label="Roughness band (n = 0.025–0.050)")

# Plot USGS 01643880 observed peak stage mark relative to inflow bed elevation
if not marks_df.empty:
    m0 = marks_df[marks_df["site"].astype(str).str.contains("01643880")]
    if not m0.empty and pd.notna(m0.iloc[0].get("peak_stage_ft", np.nan)):
        obs_stage_ft = float(m0.iloc[0]["peak_stage_ft"])
        obs_wse_ft = float(bed_ft[0]) + obs_stage_ft
        ax_a.scatter([dist_mi[0]], [obs_wse_ft], marker="^", s=80, color=PALETTE["red_strong"], edgecolors="black", zorder=10,
                     label=f"USGS 01643880 mark (+{obs_stage_ft:.1f} ft)")

for x_idx, x_lbl in zip(xs_indices, ["XS-1", "XS-2", "XS-3"]):
    ax_a.axvline(dist_mi[x_idx], color=PALETTE["grey_mid"], lw=0.9, ls=":")
    ax_a.text(dist_mi[x_idx], float(bed_ft.min()) + 5.0, x_lbl, rotation=90, ha="right", va="bottom", fontsize=7.5, color="#333333")

ax_a.set_xlabel("Distance downstream along thalweg (mi)")
ax_a.set_ylabel(label("Elevation", "elevation"))
ax_a.set_ylim(float(bed_ft.min()) - 8.0, float(wse_h_ft.max()) + 18.0)
allow_zoom(ax_a, "Longitudinal elevation profile range")
ax_a.text(0.02, 0.95, "a) Longitudinal water-surface & bed profile", transform=ax_a.transAxes, ha="left", va="top",
          fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax_a.legend(loc="upper right", fontsize=7.2, frameon=True, facecolor="white", framealpha=0.9)

# Panel b: Thalweg depth and active floodway width across roughness ensemble
ax_b = axes[0, 1]
ax_b_r = ax_b.twinx()
d_b_ft = show(h_thal_base, "water_depth")
d_l_ft = show(h_thal_low, "water_depth")
d_h_ft = show(h_thal_high, "water_depth")
w_b_ft = show(width_base_m, "length")
w_l_ft = show(width_low_m, "length")
w_h_ft = show(width_high_m, "length")

p1, = ax_b.plot(dist_mi, d_b_ft, color=PALETTE["blue_main"], lw=1.8, label="Thalweg depth (n = 0.035)")
ax_b.fill_between(dist_mi, d_l_ft, d_h_ft, color=PALETTE["blue_main"], alpha=0.22, label="Depth band (n = 0.025–0.050)")
p2, = ax_b_r.plot(dist_mi, w_b_ft, color=PALETTE["orange"], lw=1.6, ls="--", label="Floodway width (n = 0.035)")
ax_b_r.fill_between(dist_mi, w_l_ft, w_h_ft, color=PALETTE["orange"], alpha=0.18)

ax_b.set_xlabel("Distance downstream along thalweg (mi)")
ax_b.set_ylabel(label("Maximum water depth", "water_depth"))
ax_b_r.set_ylabel(label("Active floodway width", "length"))
ax_b.set_ylim(0.0, float(d_h_ft.max()) * 1.25)
ax_b_r.set_ylim(0.0, float(w_h_ft.max()) * 1.25)
allow_zoom(ax_b, "Depth range")
allow_zoom(ax_b_r, "Width range")
ax_b.text(0.02, 0.95, "b) Longitudinal depth & active floodway width", transform=ax_b.transAxes, ha="left", va="top",
          fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax_b.legend([p1, p2], [p1.get_label(), p2.get_label()], loc="upper right", fontsize=7.2, frameon=True, facecolor="white", framealpha=0.9)

# Panel c: Flood velocity profile, roughness band & wave arrival time
ax_c = axes[1, 0]
ax_c_r = ax_c.twinx()
v_b_fps = show(v_prof_base_ms, "velocity")
v_l_fps = show(v_prof_low_ms, "velocity")
v_h_fps = show(v_prof_high_ms, "velocity")

v1, = ax_c.plot(dist_mi, v_b_fps, color=PALETTE["red_strong"], lw=1.8, label="Peak velocity (n = 0.035)")
ax_c.fill_between(dist_mi, v_h_fps, v_l_fps, color=PALETTE["red_strong"], alpha=0.22, label="Velocity band (n = 0.025–0.050)")
v2 = ax_c.axhline(6.0, color=PALETTE["grey_mid"], lw=1.0, ls=":", label="Erosive hazard threshold (6 ft/s)")
v3, = ax_c_r.plot(dist_mi, arr_thal_h, color=PALETTE["blue_main"], lw=1.6, ls="-.", label="Wave arrival time (h)")

ax_c.set_xlabel("Distance downstream along thalweg (mi)")
ax_c.set_ylabel(label("Peak flood velocity", "velocity"))
ax_c_r.set_ylabel("Wave-front arrival time (h)")
ax_c.set_ylim(0.0, float(v_l_fps.max()) * 1.25)
ax_c_r.set_ylim(0.0, max(float(np.nanmax(arr_thal_h)), 1.0) * 1.25)
allow_zoom(ax_c, "Velocity profile range")
allow_zoom(ax_c_r, "Arrival time range")
ax_c.text(0.02, 0.95, f"c) Flood velocity & wave celerity ({show(wave_celerity_ms, 'velocity'):.1f} ft/s)", transform=ax_c.transAxes,
          ha="left", va="top", fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax_c.legend([v1, v2, v3], [v1.get_label(), v2.get_label(), v3.get_label()], loc="upper left", fontsize=7.0, frameon=True, facecolor="white", framealpha=0.9)

# Panel d: Cross-sectional depth profiles at XS-1, XS-2, XS-3
ax_d = axes[1, 1]
xs_colors = [PALETTE["blue_main"], PALETTE["orange"], PALETTE["red_strong"]]
for x_lbl, col_c in zip(xs_labels, xs_colors):
    sub = xs_df[xs_df["transect"] == x_lbl]
    rm_val = sub["river_mile"].iloc[0]
    ax_d.plot(sub["offset_ft"], sub["depth_base_ft"], color=col_c, lw=1.8, label=f"{x_lbl} (RM {rm_val:.1f})")
    ax_d.fill_between(sub["offset_ft"], sub["depth_low_ft"], sub["depth_high_ft"], color=col_c, alpha=0.18)

ax_d.axhline(float(show(thresh_m, "water_depth")), color=PALETTE["grey_mid"], lw=0.9, ls="--", label="Inundation threshold (0.33 ft)")
ax_d.set_xlabel(label("Cross-valley offset from thalweg", "length"))
ax_d.set_ylabel(label("Water depth", "water_depth"))
ax_d.set_ylim(0.0, float(xs_df["depth_high_ft"].max()) * 1.25)
allow_zoom(ax_d, "Cross-section water depth range")
ax_d.text(0.02, 0.95, "d) Transverse flood depth profiles (XS-1 to XS-3)", transform=ax_d.transAxes,
          ha="left", va="top", fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax_d.legend(loc="upper right", fontsize=7.2, frameon=True, facecolor="white", framealpha=0.9)

out_png = out("flood_velocity_profiles.png")
finalize_figure(fig, out_png)

complete({
    "output_file": out_png,
    "longitudinal_profile_csv": prof_csv,
    "cross_section_csv": xs_csv,
    "thalweg_length_km": round(float(dist_km.max()), 3),
    "thalweg_length_mi": round(float(dist_mi.max()), 3),
    "mean_thalweg_depth_m": round(float(h_thal_base.mean()), 3),
    "mean_thalweg_depth_ft": round(float(show(h_thal_base.mean(), "water_depth")), 2),
    "mean_floodway_width_m": round(float(width_base_m.mean()), 1),
    "mean_floodway_width_ft": round(float(show(width_base_m.mean(), "length")), 1),
    "max_floodway_width_m": round(float(width_base_m.max()), 1),
    "max_floodway_width_ft": round(float(show(width_base_m.max(), "length")), 1),
    "peak_velocity_low_m_s": round(v_peak_solver_low, 3),
    "peak_velocity_base_m_s": round(v_peak_solver_base, 3),
    "peak_velocity_high_m_s": round(v_peak_solver_high, 3),
    "peak_velocity_low_ft_s": round(float(show(v_peak_solver_low, "velocity")), 2),
    "peak_velocity_base_ft_s": round(float(show(v_peak_solver_base, "velocity")), 2),
    "peak_velocity_high_ft_s": round(float(show(v_peak_solver_high, "velocity")), 2),
    "wave_celerity_m_s": round(wave_celerity_ms, 3),
    "wave_celerity_ft_s": round(float(show(wave_celerity_ms, "velocity")), 2),
    "mean_froude_number": round(float(froude_base.mean()), 3),
    "max_froude_number": round(float(froude_base.max()), 3),
    "max_dv_hazard_m2_s": round(float(dv_hazard_m2s.max()), 3),
    "max_dv_hazard_ft2_s": round(float(dv_hazard_m2s.max() * 10.7639), 2)
})
