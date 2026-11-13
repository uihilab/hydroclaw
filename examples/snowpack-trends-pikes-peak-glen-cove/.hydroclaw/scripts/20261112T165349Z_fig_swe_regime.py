import os
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
from scipy.stats import theilslopes
from hydro_style import apply_publication_style, finalize_figure, PALETTE, show, label

apply_publication_style(font_size=13, axes_linewidth=2.0)
inp = inputs()
swe_path = inp.get("file")
metrics_path = inp.get("metrics_file")

if not swe_path or not os.path.exists(str(swe_path)):
    fail("Missing daily SNOTEL input file")
if not metrics_path or not os.path.exists(str(metrics_path)):
    fail("Missing water-year metrics input file")

df_daily = pd.read_csv(swe_path)
df_daily["date"] = pd.to_datetime(df_daily["date"])
df_daily = df_daily.sort_values("date").reset_index(drop=True)

df_m = pd.read_csv(metrics_path)
if "water_year" not in df_m.columns:
    df_m["water_year"] = pd.to_datetime(df_m["date"]).dt.year
df_m = df_m.sort_values("water_year").reset_index(drop=True)

# Compute water year and day of water year (Oct 1 = DOY 1)
dates = df_daily["date"]
wy = np.where(dates.dt.month >= 10, dates.dt.year + 1, dates.dt.year)
wy_start = pd.to_datetime((wy - 1).astype(str) + "-10-01")
doy_wy = (dates - wy_start).dt.days + 1
df_daily["water_year"] = wy
df_daily["doy_wy"] = doy_wy
df_daily = df_daily[(df_daily["doy_wy"] >= 1) & (df_daily["doy_wy"] <= 365)]

fig, axes = plt.subplots(2, 2, figsize=(13, 9.5))
ax1, ax2, ax3, ax4 = axes.flatten()

# Panel (a): Daily SWE climatology envelope & first vs second half mean
clim = df_daily.groupby("doy_wy")["swe_mm"].agg(
    median="median",
    q25=lambda x: np.nanpercentile(x, 25),
    q75=lambda x: np.nanpercentile(x, 75),
    q10=lambda x: np.nanpercentile(x, 10),
    q90=lambda x: np.nanpercentile(x, 90)
).reset_index()

early = df_daily[df_daily["water_year"] <= 2015].groupby("doy_wy")["swe_mm"].mean()
late = df_daily[df_daily["water_year"] > 2015].groupby("doy_wy")["swe_mm"].mean()

ax1.fill_between(clim["doy_wy"], show(clim["q10"].values, "depth"), show(clim["q90"].values, "depth"),
                 color=PALETTE["blue_secondary"], alpha=0.22, label="10th-90th percentile")
ax1.fill_between(clim["doy_wy"], show(clim["q25"].values, "depth"), show(clim["q75"].values, "depth"),
                 color=PALETTE["blue_main"], alpha=0.35, label="25th-75th percentile")
ax1.plot(early.index, show(early.values, "depth"), color=PALETTE["blue_main"], lw=1.8, label="Mean WY 2005-2015")
ax1.plot(late.index, show(late.values, "depth"), color=PALETTE["red_strong"], lw=1.8, ls="--", label="Mean WY 2016-2026")
ax1.set_xlabel("Day of water year (1 = Oct 1)")
ax1.set_ylabel(label("SWE", "depth"))
ax1.set_title("(a) Glen Cove SNOTEL daily regime", loc="left", fontsize=13, fontweight="bold")
ax1.legend(loc="upper left", frameon=False, fontsize=9.5)

# Panel (b): Peak SWE and Theil-Sen trend
wy_arr = df_m["water_year"].values
peak_disp = show(df_m["peak_swe_mm"].values, "depth")
ax2.plot(wy_arr, peak_disp, "o-", color=PALETTE["blue_main"], lw=1.6, markersize=5, label="Annual peak SWE")
if len(wy_arr) >= 3:
    res = theilslopes(peak_disp, wy_arr)
    ax2.plot(wy_arr, res[1] + res[0] * wy_arr, "--", color=PALETTE["red_strong"], lw=1.5,
             label=f"Sen slope ({res[0]*10:.2f}/dec)")
ax2.set_xlabel("Water year")
ax2.set_ylabel(label("Peak SWE", "depth"))
ax2.set_title("(b) Annual peak SWE", loc="left", fontsize=13, fontweight="bold")
ax2.legend(loc="upper right", frameon=False, fontsize=9.5)

# Panel (c): Peak DOY and Melt-out DOY
ax3.plot(wy_arr, df_m["peak_doy"].values, "o-", color=PALETTE["blue_main"], lw=1.5, markersize=5, label="Peak SWE DOY")
ax3.plot(wy_arr, df_m["melt_out_doy"].values, "s-", color=PALETTE["tan"], lw=1.5, markersize=5, label="Melt-out DOY")
if "season_length_days" in df_m.columns:
    ax3.plot(wy_arr, df_m["season_length_days"].values, "^--", color=PALETTE["neutral_dark"], lw=1.2, markersize=4, label="Persistent snow days")
ax3.set_ylim(0, max(df_m["melt_out_doy"].max() + 65, 425))
ax3.set_xlabel("Water year")
ax3.set_ylabel("Day of water year / duration (days)")
ax3.set_title("(c) Snowpack timing & duration", loc="left", fontsize=13, fontweight="bold")
ax3.legend(loc="upper right", ncol=2, frameon=False, fontsize=9)

# Panel (d): Seasonal melt rate vs Active 3-day melt rate
melt_disp = show(df_m["melt_rate_mm_day"].values, "depth")
ax4.plot(wy_arr, melt_disp, "o-", color=PALETTE["blue_main"], lw=1.5, markersize=5, label="Seasonal melt rate (/day)")
if "max_3day_melt_mm" in df_m.columns:
    max3_per_day = show(df_m["max_3day_melt_mm"].values / 3.0, "depth")
    ax4.plot(wy_arr, max3_per_day, "s--", color=PALETTE["red_strong"], lw=1.5, markersize=5, label="Max 3-day active melt (/day)")
    if len(wy_arr) >= 3:
        res_m3 = theilslopes(max3_per_day, wy_arr)
        ax4.plot(wy_arr, res_m3[1] + res_m3[0] * wy_arr, ":", color=PALETTE["red_strong"], lw=1.3,
                 label=f"Max 3-d slope ({res_m3[0]*10:.2f}/dec)")
ax4.set_xlabel("Water year")
ax4.set_ylabel(label("Melt rate", "depth") + "/day")
ax4.set_title("(d) Seasonal vs. active pulse melt", loc="left", fontsize=13, fontweight="bold")
ax4.legend(loc="upper right", frameon=False, fontsize=9.5)

fig.tight_layout()
out_path = out("swe_regime_summary.png")
finalize_figure(fig, out_path)

complete({
    "output_file": out_path,
    "n_years": int(len(df_m)),
    "mean_peak_swe_mm": float(df_m["peak_swe_mm"].mean()),
    "mean_melt_rate_mm_day": float(df_m["melt_rate_mm_day"].mean())
})
