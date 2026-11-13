import os
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
from scipy.stats import theilslopes
from hydro_style import apply_publication_style, finalize_figure, PALETTE, show, label

apply_publication_style(font_size=13, axes_linewidth=2.0)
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
df_ros_raw = pd.read_csv(ros_path)
df_lag = pd.read_csv(lag_path)
df_tim = pd.read_csv(tim_path)

for d in [df_m, df_sfe, df_dr, df_lag, df_tim]:
    if "water_year" not in d.columns and "Year" in d.columns:
        d["water_year"] = d["Year"]
    elif "water_year" not in d.columns and "date" in d.columns:
        d["water_year"] = pd.to_datetime(d["date"]).dt.year

# Aggregate event-level rain_on_snow_days.csv by water year
if "water_year" in df_ros_raw.columns and "ros_days" in df_ros_raw.columns:
    df_ros = df_ros_raw[["water_year", "ros_days", "ros_melt_mm"]].copy()
else:
    ros_dates = pd.to_datetime(df_ros_raw["date"])
    df_ros_raw["water_year"] = np.where(ros_dates.dt.month >= 10, ros_dates.dt.year + 1, ros_dates.dt.year)
    df_ros = df_ros_raw.groupby("water_year", as_index=False).agg(
        ros_days=("date", "count"),
        ros_melt_mm=("swe_loss_mm", "sum")
    )

df = df_m.merge(df_sfe[["water_year", "snowfall_fraction", "snowfall_mm", "precipitation_mm"]], on="water_year", how="left")
df = df.merge(df_dr[["water_year", "type", "swe_percentile", "precip_percentile"]], on="water_year", how="left")
df = df.merge(df_ros[["water_year", "ros_days", "ros_melt_mm"]], on="water_year", how="left")
df["ros_days"] = df["ros_days"].fillna(0)
df["ros_melt_mm"] = df["ros_melt_mm"].fillna(0.0)
df = df.merge(df_lag[["water_year", "lag_days"]], on="water_year", how="left")
if "DoY_50pct_TotalQ" in df_tim.columns:
    df = df.merge(df_tim[["water_year", "DoY_50pct_TotalQ"]].rename(columns={"DoY_50pct_TotalQ": "q50_doy"}), on="water_year", how="left")
elif "q50_doy" in df_tim.columns:
    df = df.merge(df_tim[["water_year", "q50_doy"]], on="water_year", how="left")
else:
    df["q50_doy"] = df["peak_doy"] + df["lag_days"]

df = df.sort_values("water_year").reset_index(drop=True)
wy = df["water_year"].values

fig, axes = plt.subplots(2, 2, figsize=(13, 9.5))
ax1, ax2, ax3, ax4 = axes.flatten()

# Panel (a): Snowfall fraction
sfe_pct = df["snowfall_fraction"].values * 100.0
ax1.plot(wy, sfe_pct, "o-", color=PALETTE["blue_main"], lw=1.8, markersize=5, label="Snowfall fraction (%)")
if len(wy) >= 3:
    res = theilslopes(sfe_pct, wy)
    ax1.plot(wy, res[1] + res[0] * wy, "--", color=PALETTE["blue_secondary"], lw=1.3, label=f"Sen slope ({res[0]*10:.1f} %/dec)")
ax1.set_xlabel("Water year")
ax1.set_ylabel("Snowfall fraction of precip (%)")
ax1.set_title("(a) Precipitation partitioning", loc="left", fontsize=13, fontweight="bold")
ax1.legend(loc="lower left", frameon=False, fontsize=9.5)

# Panel (b): Snow drought classification (SWE percentile vs Precip percentile)
colors_map = {
    "none": PALETTE["neutral_mid"],
    "dry": PALETTE["tan"],
    "warm": PALETTE["red_strong"],
    "warm_dry": PALETTE["violet"]
}
label_map = {
    "none": "Normal",
    "dry": "Dry snow drought",
    "warm": "Warm snow drought",
    "warm_dry": "Compound warm-dry"
}
for dtype, grp in df.groupby("type"):
    c = colors_map.get(dtype, PALETTE["blue_main"])
    lbl = label_map.get(dtype, str(dtype).replace("_", " ").title())
    ax2.scatter(grp["precip_percentile"], grp["swe_percentile"], color=c, s=50, label=f"{lbl} (n={len(grp)})", zorder=3)
    for _, row in grp.iterrows():
        if row["type"] == "warm" or row["swe_percentile"] < 15:
            ax2.annotate(str(int(row["water_year"])), (row["precip_percentile"], row["swe_percentile"]), xytext=(5, 2), textcoords="offset points", fontsize=8.5)
ax2.axhline(30, color=PALETTE["neutral"], ls="--", lw=1)
ax2.axvline(30, color=PALETTE["neutral"], ls="--", lw=1)
ax2.set_xlim(-2, 105)
ax2.set_ylim(-2, 108)
ax2.set_xlabel("Oct-Apr precipitation percentile (%)")
ax2.set_ylabel("Peak SWE percentile (%)")
ax2.set_title("(b) Warm vs. dry snow drought", loc="left", fontsize=13, fontweight="bold")
ax2.legend(loc="lower right", frameon=False, fontsize=9.5)

# Panel (c): Rain-on-snow days and ROS melt contribution
ros_melt_disp = show(df["ros_melt_mm"].values, "depth")
ax3.bar(wy - 0.18, df["ros_days"].values, width=0.36, color=PALETTE["teal"], label="ROS days (count)")
ax3_r = ax3.twinx()
ax3_r.set_xlabel("Water year")
ax3_r.spines["right"].set_visible(True)
ax3_r.plot(wy + 0.18, ros_melt_disp, "s-", color=PALETTE["red_strong"], lw=1.4, markersize=4.5, label="ROS snowmelt")
ax3.set_ylim(0, max(df["ros_days"].max() * 1.25, 6))
ax3_r.set_ylim(0, max(ros_melt_disp.max() * 1.25, 1.0))
ax3.set_xlabel("Water year")
ax3.set_ylabel("Rain-on-snow events (days)")
ax3_r.set_ylabel(label("ROS snowmelt", "depth"))
ax3.set_title("(c) Rain-on-snow frequency & ablation", loc="left", fontsize=13, fontweight="bold")
h1, l1 = ax3.get_legend_handles_labels()
h2, l2 = ax3_r.get_legend_handles_labels()
ax3.legend(h1 + h2, l1 + l2, loc="upper left", frameon=False, fontsize=9.5)

# Panel (d): Snowpack-to-streamflow coupling (Peak SWE DOY, Center of Volume Q50 DOY, Lag)
ax4.plot(wy, df["peak_doy"].values, "o-", color=PALETTE["blue_main"], lw=1.5, markersize=4.5, label="Peak SWE DOY")
ax4.plot(wy, df["q50_doy"].values, "s-", color=PALETTE["tan"], lw=1.5, markersize=4.5, label="Streamflow Q50 DOY")
ax4.plot(wy, df["lag_days"].values, "^--", color=PALETTE["neutral_dark"], lw=1.3, markersize=4.5, label="High-flow lag (days)")
ax4.set_ylim(min(df["lag_days"].min() - 25, -170), max(df["q50_doy"].max() + 55, 410))
ax4.set_xlabel("Water year")
ax4.set_ylabel("Day of water year / lag (days)")
ax4.set_title("(d) Fountain Creek runoff timing & lag", loc="left", fontsize=13, fontweight="bold")
ax4.legend(loc="upper left", ncol=2, frameon=False, fontsize=9)

fig.tight_layout()
out_path = out("melt_attribution_coupling.png")
finalize_figure(fig, out_path)

complete({
    "output_file": out_path,
    "mean_snowfall_fraction": float(np.nanmean(df["snowfall_fraction"])),
    "mean_lag_days": float(np.nanmean(df["lag_days"])),
    "total_ros_days": int(df["ros_days"].sum())
})
