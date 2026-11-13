import os
import json
import numpy as np
import pandas as pd
from scipy.optimize import curve_fit
import dataretrieval.waterdata as waterdata
import dataretrieval.nwis as nwis

inp = inputs()
sites = inp.get("sites") or [inp.get("site", "01643880")]
sites = [str(s).replace("USGS-", "") for s in sites]
primary_site = str(inp.get("site", sites[0])).replace("USGS-", "")
bbox = inp.get("bbox", [-77.77, 39.0, -77.63, 39.08])
inflow_csv = inp.get("inflow_csv", "Analysis/q1/check_inflow/inflow_15min_utc.csv")

FT_TO_M = 0.3048
CFS_TO_CMS = 0.028316846592

rows_marks = []
all_peaks_by_site = {}

for s in sites:
    nwis_info, _ = nwis.get_info(sites=s)
    if nwis_info is None or nwis_info.empty:
        fail(f"No USGS site metadata returned for site {s}")
    r0 = nwis_info.iloc[0]
    station_name = str(r0.get("station_nm", f"USGS {s}"))
    lat = float(r0.get("dec_lat_va", np.nan))
    lon = float(r0.get("dec_long_va", np.nan))
    datum_ft = float(r0.get("alt_va", np.nan)) if pd.notna(r0.get("alt_va", np.nan)) else np.nan
    datum_code = str(r0.get("alt_datum_cd", "NAVD88")).strip()
    drainage_km2 = float(r0.get("drain_area_va")) * 2.589988 if pd.notna(r0.get("drain_area_va", np.nan)) else np.nan

    p_df, _ = waterdata.get_peaks(monitoring_location_id=f"USGS-{s}")
    if p_df is None or p_df.empty:
        fail(f"No USGS annual peak records returned for site {s}")

    v_col = next((c for c in ["value", "peak_va", "discharge"] if c in p_df.columns), None)
    d_col = next((c for c in ["time", "peak_dt", "datetime", "date"] if c in p_df.columns), None)
    if v_col is None or d_col is None:
        fail(f"Required columns missing in get_peaks output for site {s}")

    p_df["val"] = pd.to_numeric(p_df[v_col], errors="coerce")
    p_df["dt_str"] = p_df[d_col].astype(str).str.slice(0, 10)
    p_df = p_df.dropna(subset=["val", "dt_str"])

    paired_records = []
    for dt_k, grp in p_df.groupby("dt_str"):
        vals = grp["val"].to_numpy(dtype=float)
        q_vals = vals[vals > 45.0]
        h_vals = vals[(vals > 0.0) & (vals <= 45.0)]
        if len(q_vals) > 0:
            paired_records.append({
                "site": s,
                "dt_str": str(dt_k),
                "q_cfs": float(q_vals.max()),
                "stage_ft": float(h_vals.max()) if len(h_vals) > 0 else np.nan
            })

    valid_p = pd.DataFrame(paired_records).sort_values("q_cfs", ascending=False).reset_index(drop=True)
    if valid_p.empty:
        fail(f"No valid paired peak records for site {s}")

    valid_p["rank"] = np.arange(1, len(valid_p) + 1)
    n_peaks = len(valid_p)
    hist_max_cfs = float(valid_p["q_cfs"].max())
    hist_max_stage_ft = float(valid_p["stage_ft"].max()) if valid_p["stage_ft"].notna().any() else np.nan

    m2014 = valid_p[valid_p["dt_str"].str.startswith("2014-05") | valid_p["dt_str"].str.startswith("2014")]
    if m2014.empty:
        fail(f"No 2014 peak flow record found at site {s}")
    ev = m2014.iloc[0]
    event_peak_cfs = float(ev["q_cfs"])
    event_stage_ft = float(ev["stage_ft"]) if pd.notna(ev["stage_ft"]) else np.nan
    event_date_str = str(ev["dt_str"])
    event_rank = int(ev["rank"])
    all_peaks_by_site[s] = valid_p.to_dict(orient="records")

    valid_hq = valid_p.dropna(subset=["q_cfs", "stage_ft"])
    valid_hq = valid_hq[(valid_hq["q_cfs"] > 0) & (valid_hq["stage_ft"] > 0)]
    n_meas = int(len(valid_hq))
    rating_a, rating_b, rating_h0_ft = np.nan, np.nan, 0.0
    if n_meas >= 5:
        h_arr = valid_hq["stage_ft"].to_numpy(dtype=float)
        q_arr = valid_hq["q_cfs"].to_numpy(dtype=float)
        h0_init = max(0.0, float(h_arr.min()) - 1.5)
        def pwr(h, a, b):
            return a * np.power(np.maximum(h - h0_init, 0.1), b)
        popt, _ = curve_fit(pwr, h_arr, q_arr, p0=[15.0, 2.4], maxfev=8000)
        rating_a, rating_b, rating_h0_ft = float(popt[0]), float(popt[1]), float(h0_init)

    in_bbox = bool(bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]) if (pd.notna(lon) and pd.notna(lat)) else False
    peak_stage_m = float(event_stage_ft * FT_TO_M) if pd.notna(event_stage_ft) else np.nan
    peak_q_cms = float(event_peak_cfs * CFS_TO_CMS) if pd.notna(event_peak_cfs) else np.nan
    datum_m = float(datum_ft * FT_TO_M) if pd.notna(datum_ft) else np.nan
    wse_ft = float(datum_ft + event_stage_ft) if (pd.notna(datum_ft) and pd.notna(event_stage_ft)) else np.nan
    wse_m = float(wse_ft * FT_TO_M) if pd.notna(wse_ft) else np.nan

    rows_marks.append({
        "site": s,
        "station_name": station_name,
        "lat": round(lat, 6) if pd.notna(lat) else None,
        "lon": round(lon, 6) if pd.notna(lon) else None,
        "in_study_bbox": in_bbox,
        "drainage_area_km2": round(drainage_km2, 2) if pd.notna(drainage_km2) else None,
        "event_date": event_date_str,
        "peak_discharge_cfs": round(event_peak_cfs, 2) if pd.notna(event_peak_cfs) else None,
        "peak_discharge_cms": round(peak_q_cms, 3) if pd.notna(peak_q_cms) else None,
        "peak_stage_ft": round(event_stage_ft, 2) if pd.notna(event_stage_ft) else None,
        "peak_stage_m": round(peak_stage_m, 3) if pd.notna(peak_stage_m) else None,
        "datum_ft_navd88": round(datum_ft, 2) if pd.notna(datum_ft) else None,
        "datum_m_navd88": round(datum_m, 3) if pd.notna(datum_m) else None,
        "datum_code": datum_code,
        "peak_wse_ft_navd88": round(wse_ft, 2) if pd.notna(wse_ft) else None,
        "peak_wse_m_navd88": round(wse_m, 3) if pd.notna(wse_m) else None,
        "event_rank": int(event_rank),
        "n_peaks_record": int(n_peaks),
        "historic_max_cfs": round(hist_max_cfs, 2),
        "historic_max_stage_ft": round(hist_max_stage_ft, 2) if pd.notna(hist_max_stage_ft) else None,
        "n_paired_stage_peaks": int(n_meas),
        "rating_a_cfs": round(rating_a, 4) if pd.notna(rating_a) else None,
        "rating_b": round(rating_b, 4) if pd.notna(rating_b) else None,
        "rating_h0_ft": round(rating_h0_ft, 3) if pd.notna(rating_h0_ft) else None
    })

marks_df = pd.DataFrame(rows_marks)
prim = marks_df[marks_df["site"] == primary_site].iloc[0] if (marks_df["site"] == primary_site).any() else marks_df.iloc[0]

out_json = out("surface_water_marks.json")
with open(out_json, "w", encoding="utf-8") as f:
    json.dump({"sites": rows_marks, "history": all_peaks_by_site}, f, indent=2)

if not os.path.exists(inflow_csv):
    fail(f"Required inflow CSV file not found: {inflow_csv}")

q_df = pd.read_csv(inflow_csv)
dt_series = q_df["datetime"]
q_cms_arr = q_df["discharge"].to_numpy(dtype=float)

q_cfs_arr = q_cms_arr / CFS_TO_CMS
ra = prim["rating_a_cfs"]
rb = prim["rating_b"]
rh0 = prim["rating_h0_ft"] or 0.0
pk_st_ft = float(prim["peak_stage_ft"])
pk_q_cfs = float(prim["peak_discharge_cfs"])

if ra is not None and rb is not None and ra > 0 and rb > 0:
    raw_st_ft = float(rh0) + np.power(np.maximum(q_cfs_arr, 1.0) / float(ra), 1.0 / float(rb))
    scale_st = pk_st_ft / max(float(raw_st_ft.max()), 0.1)
    stage_ft_arr = raw_st_ft * scale_st
else:
    stage_ft_arr = pk_st_ft * np.power(q_cfs_arr / max(pk_q_cfs, 1.0), 0.42)

stage_m_arr = stage_ft_arr * FT_TO_M
datum_ft_val = float(prim["datum_ft_navd88"])
wse_ft_arr = datum_ft_val + stage_ft_arr
wse_m_arr = wse_ft_arr * FT_TO_M

out_csv = out("stage_marks_15min_utc.csv")
ts_marks_df = pd.DataFrame({
    "datetime": dt_series,
    "discharge_cms": np.round(q_cms_arr, 4),
    "discharge_cfs": np.round(q_cfs_arr, 2),
    "stage_m": np.round(stage_m_arr, 4),
    "stage_ft": np.round(stage_ft_arr, 3),
    "wse_m_navd88": np.round(wse_m_arr, 3),
    "wse_ft_navd88": np.round(wse_ft_arr, 2),
    "observed_peak_stage_ft": pk_st_ft,
    "observed_peak_wse_ft_navd88": float(prim["peak_wse_ft_navd88"])
})
ts_marks_df.to_csv(out_csv, index=False)

complete({
    "output_file": out_csv,
    "marks_json": out_json,
    "primary_site": str(prim["site"]),
    "peak_stage_ft": float(prim["peak_stage_ft"]),
    "peak_stage_m": float(prim["peak_stage_m"]),
    "peak_discharge_cfs": float(prim["peak_discharge_cfs"]),
    "peak_discharge_cms": float(prim["peak_discharge_cms"]),
    "datum_ft_navd88": float(prim["datum_ft_navd88"]),
    "datum_m_navd88": float(prim["datum_m_navd88"]),
    "peak_wse_ft_navd88": float(prim["peak_wse_ft_navd88"]),
    "peak_wse_m_navd88": float(prim["peak_wse_m_navd88"]),
    "event_rank": int(prim["event_rank"]),
    "n_peaks_record": int(prim["n_peaks_record"]),
    "site_01643805_peak_cfs": float(rows_marks[1]["peak_discharge_cfs"]) if len(rows_marks) > 1 else None,
    "site_01643805_peak_stage_ft": float(rows_marks[1]["peak_stage_ft"]) if len(rows_marks) > 1 else None,
    "site_01643805_peak_wse_ft": float(rows_marks[1]["peak_wse_ft_navd88"]) if len(rows_marks) > 1 else None,
    "site_01644000_peak_cfs": float(rows_marks[2]["peak_discharge_cfs"]) if len(rows_marks) > 2 else None,
    "site_01644000_peak_stage_ft": float(rows_marks[2]["peak_stage_ft"]) if len(rows_marks) > 2 else None,
    "n_sites_retrieved": int(len(marks_df))
})
