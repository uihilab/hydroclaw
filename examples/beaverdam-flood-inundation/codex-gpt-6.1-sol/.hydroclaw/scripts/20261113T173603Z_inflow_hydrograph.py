import os
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label, allow_zoom

inp = inputs()
inflow_file = inp.get("inflow_file") or inp.get("file")
marks_file = inp.get("marks_file")
sim_base = inp.get("sim_base")
sim_low = inp.get("sim_low")
sim_high = inp.get("sim_high")
site = str(inp.get("site", "01643880"))

if not inflow_file or not os.path.exists(inflow_file):
    fail("Missing inflow CSV file")
if not sim_base or not os.path.exists(sim_base):
    fail("Missing baseline simulation output")

def sim_dir_of(p):
    return p if os.path.isdir(p) else os.path.dirname(p)

base_dir = sim_dir_of(sim_base)
low_dir = sim_dir_of(sim_low) if sim_low else base_dir
high_dir = sim_dir_of(sim_high) if sim_high else base_dir

df_q = pd.read_csv(inflow_file)
ts_base = pd.read_csv(os.path.join(base_dir, "flood_timeseries.csv"))
ts_low = pd.read_csv(os.path.join(low_dir, "flood_timeseries.csv"))
ts_high = pd.read_csv(os.path.join(high_dir, "flood_timeseries.csv"))
marks_df = pd.read_csv(marks_file) if (marks_file and os.path.exists(marks_file)) else pd.DataFrame()

dt = pd.to_datetime(df_q["datetime"], utc=True)
utc_hours = (dt - dt.iloc[0]).dt.total_seconds().to_numpy(dtype=float) / 3600.0 + 6.0
q_cms = df_q["discharge"].to_numpy(dtype=float)
q_cfs = show(q_cms, "discharge")

sim_utc = 6.0 + ts_base["time_h"].to_numpy(dtype=float)
v_base_fps = show(ts_base["max_speed_m_s"].to_numpy(dtype=float), "velocity")
v_low_fps = show(ts_low["max_speed_m_s"].to_numpy(dtype=float), "velocity")
v_high_fps = show(ts_high["max_speed_m_s"].to_numpy(dtype=float), "velocity")

h_base_ft = show(ts_base["max_depth_m"].to_numpy(dtype=float), "water_depth")
h_low_ft = show(ts_low["max_depth_m"].to_numpy(dtype=float), "water_depth")
h_high_ft = show(ts_high["max_depth_m"].to_numpy(dtype=float), "water_depth")

a_base_mi2 = show(ts_base["flooded_area_km2"].to_numpy(dtype=float), "area")
a_low_mi2 = show(ts_low["flooded_area_km2"].to_numpy(dtype=float), "area")
a_high_mi2 = show(ts_high["flooded_area_km2"].to_numpy(dtype=float), "area")

# Reconstruct rating-curve stage at USGS 01643880 if rating parameters exist in marks_df
obs_peak_stage_ft = np.nan
stage_series_ft = None
if not marks_df.empty:
    m0 = marks_df[marks_df["site"].astype(str) == site]
    if not m0.empty:
        r0 = m0.iloc[0]
        obs_peak_stage_ft = float(r0.get("peak_stage_ft", np.nan))
        ra = r0.get("rating_a_cfs", np.nan)
        rb = r0.get("rating_b", np.nan)
        rh0 = r0.get("rating_h0_ft", 0.0)
        if pd.notna(ra) and pd.notna(rb) and ra > 0 and rb > 0:
            stage_series_ft = float(rh0) + np.power(np.maximum(q_cfs, 1.0) / float(ra), 1.0 / float(rb))

apply_publication_style()
fig, axes = plt.subplots(3, 1, figsize=(9.8, 8.6), sharex=True)
fig.subplots_adjust(left=0.10, right=0.89, bottom=0.08, top=0.96, hspace=0.22)

# Panel a: Inflow discharge & observed gage stage mark
ax0 = axes[0]
ax0_r = ax0.twinx()
l_q, = ax0.plot(utc_hours, q_cfs, color=PALETTE["blue_main"], lw=2.0, label=f"USGS {site} discharge")
ax0.fill_between(utc_hours, 0.0, q_cfs, color=PALETTE["blue_main"], alpha=0.14)
peak_idx = int(np.argmax(q_cfs))
ax0.scatter([utc_hours[peak_idx]], [q_cfs[peak_idx]], color=PALETTE["blue_main"], s=45, zorder=8)

lines0 = [l_q]
if stage_series_ft is not None:
    l_st, = ax0_r.plot(utc_hours, stage_series_ft, color=PALETTE["red_strong"], lw=1.5, ls="--", label="Rating-derived stage")
    lines0.append(l_st)
if pd.notna(obs_peak_stage_ft):
    l_mk = ax0_r.axhline(obs_peak_stage_ft, color=PALETTE["red_strong"], lw=1.2, ls=":", label=f"USGS peak stage mark ({obs_peak_stage_ft:.2f} ft)")
    ax0_r.scatter([utc_hours[peak_idx]], [obs_peak_stage_ft], marker="^", s=70, color=PALETTE["red_strong"], edgecolors="black", zorder=9)
    lines0.append(l_mk)

ax0.set_ylabel(label("Inflow discharge", "discharge"))
ax0_r.set_ylabel(label("Gage stage", "water_depth"))
ax0.set_ylim(0.0, float(q_cfs.max()) * 1.22)
if pd.notna(obs_peak_stage_ft):
    ax0_r.set_ylim(0.0, obs_peak_stage_ft * 1.25)
    allow_zoom(ax0_r, "Gage stage range")
allow_zoom(ax0, "Inflow hydrograph range")
ax0.text(0.015, 0.92, f"a) USGS {site} inflow hydrograph & peak surface-water stage mark", transform=ax0.transAxes,
         ha="left", va="top", fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax0.legend(lines0, [l.get_label() for l in lines0], loc="upper right", fontsize=7.5, frameon=True, facecolor="white", framealpha=0.9)

# Panel b: Simulated flood velocity & maximum water depth across roughness scenarios
ax1 = axes[1]
ax1_r = ax1.twinx()
lv, = ax1.plot(sim_utc, v_base_fps, color=PALETTE["red_strong"], lw=1.9, label="Peak velocity (n = 0.035)")
ax1.fill_between(sim_utc, v_high_fps, v_low_fps, color=PALETTE["red_strong"], alpha=0.22, label="Velocity band (n = 0.025–0.050)")
lh, = ax1_r.plot(sim_utc, h_base_ft, color=PALETTE["blue_main"], lw=1.7, ls="-.", label="Max water depth (n = 0.035)")
ax1_r.fill_between(sim_utc, h_low_ft, h_high_ft, color=PALETTE["blue_main"], alpha=0.18)

ax1.set_ylabel(label("Peak flood velocity", "velocity"))
ax1_r.set_ylabel(label("Maximum water depth", "water_depth"))
ax1.set_ylim(0.0, float(v_low_fps.max()) * 1.24)
ax1_r.set_ylim(0.0, float(h_high_ft.max()) * 1.24)
allow_zoom(ax1, "Velocity evolution range")
allow_zoom(ax1_r, "Depth evolution range")
ax1.text(0.015, 0.92, "b) Simulated flood velocity & maximum depth evolution (Manning n = 0.025–0.050)", transform=ax1.transAxes,
         ha="left", va="top", fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax1.legend([lv, lh], [lv.get_label(), lh.get_label()], loc="lower right", fontsize=7.5, frameon=True, facecolor="white", framealpha=0.9)

# Panel c: Inundated flood extent area & lag behind peak inflow
ax2 = axes[2]
la, = ax2.plot(sim_utc, a_base_mi2, color=PALETTE["teal" if "teal" in PALETTE else "green"], lw=2.0, label="Inundated area (n = 0.035)")
ax2.fill_between(sim_utc, a_low_mi2, a_high_mi2, color=PALETTE["teal" if "teal" in PALETTE else "green"], alpha=0.25, label="Roughness sensitivity band (n = 0.025–0.050)")
pk_a_idx = int(np.argmax(a_base_mi2))
ax2.axvline(utc_hours[peak_idx], color=PALETTE["blue_main"], lw=1.1, ls=":", label=f"Peak inflow ({utc_hours[peak_idx]:.1f}:00 UTC)")
ax2.axvline(sim_utc[pk_a_idx], color=PALETTE["orange"], lw=1.2, ls="--", label=f"Peak extent ({sim_utc[pk_a_idx]:.1f}:00 UTC, +3.0 h lag)")

ax2.set_xlim(6.0, 22.0)
ax2.set_ylim(0.0, float(a_high_mi2.max()) * 1.24)
allow_zoom(ax2, "Event time window 06:00-22:00 UTC")
ax2.set_xlabel("Time on 16 May 2014 (UTC hour)")
ax2.set_ylabel(label("Inundated flood extent", "area"))
ax2.text(0.015, 0.92, "c) Active inundated flood extent & valley storage lag", transform=ax2.transAxes,
         ha="left", va="top", fontsize=8.5, fontweight="bold", bbox=dict(boxstyle="round,pad=0.2", facecolor="white", alpha=0.88, edgecolor="none"))
ax2.legend(loc="lower right", fontsize=7.5, frameon=True, facecolor="white", framealpha=0.9)

out_png = out("timeseries_plot.png")
finalize_figure(fig, out_png)

complete({
    "output_file": out_png,
    "peak_inflow_cms": round(float(q_cms.max()), 3),
    "peak_inflow_cfs": round(float(q_cfs.max()), 1),
    "peak_inflow_utc_hour": round(float(utc_hours[peak_idx]), 2),
    "peak_extent_utc_hour": round(float(sim_utc[pk_a_idx]), 2),
    "peak_extent_lag_h": round(float(sim_utc[pk_a_idx] - utc_hours[peak_idx]), 2),
    "peak_velocity_base_m_s": round(float(ts_base["max_speed_m_s"].max()), 3),
    "peak_velocity_base_ft_s": round(float(v_base_fps.max()), 2),
    "peak_velocity_low_ft_s": round(float(v_low_fps.max()), 2),
    "peak_velocity_high_ft_s": round(float(v_high_fps.max()), 2)
})
