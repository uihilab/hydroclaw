import os
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
from scipy.stats import theilslopes
from hydro_style import apply_publication_style, finalize_figure, PALETTE, show, label

apply_publication_style()
inp = inputs()

m_path = inp.get("file")
sfe_path = inp.get("sfe_file")
dr_path = inp.get("drought_file")
ros_path = inp.get("ros_file")
lag_path = inp.get("lag_file")
tim_path = inp.get("timing_file")

for p, name in [(m_path, "metrics"), (sfe_path, "snowfall_frac"), (dr_path, "snow_drought"), (ros_path, "rain_on_snow"), (lag_path, "snow_flow_lag"), (tim_path, "flow_timing")]:
    if not p or not os.path.exists(str(p)):
        fail(f"Missing required input file for {name}: {p}")

df_m = pd.read_csv(m_path)
df_sfe = pd.read_csv(sfe_path)
df_dr = pd.read_csv(dr_path)
df_ros = pd.read_csv(ros_path)
df_lag = pd.read_csv(lag_path)
df_tim = pd.read_csv(tim_path)

for d in [df_m, df_sfe, df_dr, df_ros, df_lag, df_tim]:
    if "water_year" not in d.columns and "Year" in d.columns:
        d["water_year"] = d["Year"]
    elif "water_year" not in d.columns and "date" in d.columns:
        d["water_year"] = pd.to_datetime(d["date"]).dt.year

df = df_m.merge(df_sfe[["water_year", "snowfall_fraction", "snowfall_mm", "precip_mm", "mean_temp_c"]], on="water_year", how="left")
df = df.merge(df_dr[["water_year", "drought_type", "swe_pct", "precip_pct"]], on="water_year", how="left")
df = df.merge(df_ros[["water_year", "ros_days", "ros_melt_mm"]], on="water_year", how="left")
df = df.merge(df_lag[["water_year", "lag_days", "high_flow_doy", "annual_mean_q_cms"]], on="water_year", how="left")
if "q50_doy" in df_tim.columns:
    df = df.merge(df_tim[["water_year", "q50_doy"]], on="water_year", how="left")
else:
    df["q50_doy"] = df["high_flow_doy"]

df = df.sort_values("water_year").reset_index(drop=True)
wy = df["water_year"].values

fig, axes = plt.subplots(2, 2, figsize=(12, 8.5))
ax1, ax2, ax3, ax4 = axes.flatten()

# Panel (a): Snowfall fraction & Mean Temperature
sfe_pct = df["snowfall_fraction"].values * 100.0
ax1.plot(wy, sfe_pct, "o-", color=PALETTE["blue_main"], lw=1.8, markersize=5, label="Snowfall fraction (%)")
if len(wy) >= 3:
    res = theilslopes(sfe_pct, wy)
    ax1.plot(wy, res[1] + res[0] * wy, "--", color=PALETTE["blue_dark"], lw=1.3, label=f"Slope ({res[0]*10:.1f} %/dec)")
ax1.set_xlabel("Water year")
ax1.set_ylabel("Snowfall fraction of precip (%)")
ax1.text(0.02, 0.93, "(a) Precipitation partitioning", transform=ax1.transAxes, fontweight="bold", va="top")
ax1.legend(loc="lower left", frameon=False, fontsize=8)

# Panel (b): Snow drought classification (SWE percentile vs Precip percentile)
colors_map = {
    "normal": PALETTE["grey_mid"],
    "dry_snow_drought": PALETTE["orange_warm"],
    "warm_snow_drought": PALETTE["red_strong"],
    "compound_warm_dry_drought": PALETTE["purple_main"] if "purple_main" in PALETTE else "#7b3294"
}
for dtype, grp in df.groupby("drought_type"):
    c = colors_map.get(dtype, PALETTE["blue_main"])
    lbl = str(dtype).replace("_", " ").title()
    ax2.scatter(grp["precip_pct"], grp["swe_pct"], color=c, s=45, label=f"{lbl} (n={len(grp)})", zorder=3)
    for _, row in grp.iterrows():
        if row["drought_type"] != "normal":
            ax2.annotate(str(int(row["water_year"])), (row["precip_pct"], row["swe_pct"]), xytext=(4, 3), textcoords="offset points", fontsize=7.5)
ax2.axhline(30, color=PALETTE["grey_light"], ls="--", lw=1)
ax2.axvline(30, color=PALETTE["grey_light"], ls="--", lw=1)
ax2.set_xlabel("Oct-Apr precipitation percentile (%)")
ax2.set_ylabel("Peak SWE percentile (%)")
ax2.text(0.02, 0.93, "(b) Warm vs. dry snow drought", transform=ax2.transAxes, fontweight="bold", va="top")
ax2.legend(loc="lower right", frameon=False, fontsize=8)

# Panel (c): Rain-on-snow days and ROS melt contribution
ros_melt_disp = show(df["ros_melt_mm"].fillna(0).values, "depth")
ax3.bar(wy - 0.18, df["ros_days"].fillna(0).values, width=0.36, color=PALETTE["teal_main"] if "teal_main" in PALETTE else PALETTE["blue_light"], label="ROS days (count)")
ax3_r = ax3.twinx()
ax3_r.plot(wy + 0.18, ros_melt_disp, "s-", color=PALETTE["red_strong"], lw=1.4, markersize=4.5, label="ROS melt")
ax3.set_xlabel("Water year")
ax3.set_ylabel("Rain-on-snow events (days)")
ax3_r.set_ylabel(label("ROS snowmelt", "depth"))
ax3.text(0.02, 0.93, "(c) Rain-on-snow frequency & ablation", transform=ax3.transAxes, fontweight="bold", va="top")
h1, l1 = ax3.get_legend_handles_labels()
h2, l2 = ax3_r.get_legend_handles_labels()
ax3.legend(h1 + h2, l1 + l2, loc="upper right", frameon=False, fontsize=8)

# Panel (d): Snowpack-to-streamflow coupling (Peak SWE DOY, Center of Volume Q50 DOY, Lag)
ax4.plot(wy, df["peak_doy"].values, "o-", color=PALETTE["blue_main"], lw=1.5, markersize=4.5, label="Peak SWE DOY")
ax4.plot(wy, df["q50_doy"].values, "s-", color=PALETTE["orange_warm"], lw=1.5, markersize=4.5, label="Streamflow Q50 DOY")
ax4.plot(wy, df["lag_days"].values, "^--", color=PALETTE["grey_dark"], lw=1.3, markersize=4.5, label="High-flow lag (days)")
ax4.set_xlabel("Water year")
ax4.set_ylabel("Day of water year / lag (days)")
ax4.text(0.02, 0.93, "(d) Fountain Creek runoff timing & lag", transform=ax4.transAxes, fontweight="bold", va="top")
ax4.legend(loc="lower left", frameon=False, fontsize=8)

fig.tight_layout()
out_path = out("melt_attribution_coupling.png")
finalize_figure(fig, out_path)

complete({
    "output_file": out_path,
    "mean_snowfall_fraction": float(np.nanmean(df["snowfall_fraction"])),
    "mean_lag_days": float(np.nanmean(df["lag_days"])),
    "total_ros_days": int(df["ros_days"].sum())
})
