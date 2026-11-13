import os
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

FT_TO_M = 0.3048
CFS_TO_CMS = 0.028316846592

rows_marks = []
all_peaks_list = []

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

    if hasattr(waterdata, "get_peaks"):
        p_df, _ = waterdata.get_peaks(monitoring_location_id=f"USGS-{s}")
        peaks_df = p_df.copy() if p_df is not None else pd.DataFrame()
    else:
        p_df, _ = nwis.get_peak(sites=s)
        peaks_df = p_df.reset_index() if p_df is not None else pd.DataFrame()

    if peaks_df.empty:
        fail(f"No USGS annual peak records returned for site {s}")

    q_col = next((c for c in ["peak_va", "value", "discharge", "peak_streamflow"] if c in peaks_df.columns), None)
    h_col = next((c for c in ["gage_ht", "gage_height", "stage", "peak_gage_height"] if c in peaks_df.columns), None)
    d_col = next((c for c in ["peak_dt", "time", "datetime", "date"] if c in peaks_df.columns), None)
    if q_col is None:
        fail(f"Peak discharge column missing for site {s}")

    peaks_df["q_cfs"] = pd.to_numeric(peaks_df[q_col], errors="coerce")
    peaks_df["stage_ft"] = pd.to_numeric(peaks_df[h_col], errors="coerce") if h_col else np.nan
    peaks_df["dt_str"] = peaks_df[d_col].astype(str).str.slice(0, 10) if d_col else ""
    peaks_df["site"] = s
    valid_p = peaks_df.dropna(subset=["q_cfs"]).sort_values("q_cfs", ascending=False).reset_index(drop=True)
    if valid_p.empty:
        fail(f"No valid numeric peak discharges for site {s}")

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
    all_peaks_list.append(valid_p[["site", "dt_str", "q_cfs", "stage_ft", "rank"]])

    # Fit stage-discharge power law from peak stage-flow pairs across the record
    valid_hq = valid_p.dropna(subset=["q_cfs", "stage_ft"])
    valid_hq = valid_hq[(valid_hq["q_cfs"] > 0) & (valid_hq["stage_ft"] > 0)]
    n_meas = int(len(valid_hq))
    rating_a, rating_b, rating_h0_ft = np.nan, np.nan, 0.0
    if n_meas >= 5:
        h_vals = valid_hq["stage_ft"].to_numpy(dtype=float)
        q_vals = valid_hq["q_cfs"].to_numpy(dtype=float)
        h0_init = max(0.0, float(h_vals.min()) - 0.5)
        def pwr(h, a, b):
            return a * np.power(np.maximum(h - h0_init, 0.05), b)
        popt, _ = curve_fit(pwr, h_vals, q_vals, p0=[25.0, 2.2], maxfev=5000)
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
        "lat": round(lat, 6) if pd.notna(lat) else np.nan,
        "lon": round(lon, 6) if pd.notna(lon) else np.nan,
        "in_study_bbox": in_bbox,
        "drainage_area_km2": round(drainage_km2, 2) if pd.notna(drainage_km2) else np.nan,
        "event_date": event_date_str,
        "peak_discharge_cfs": round(event_peak_cfs, 2) if pd.notna(event_peak_cfs) else np.nan,
        "peak_discharge_cms": round(peak_q_cms, 3) if pd.notna(peak_q_cms) else np.nan,
        "peak_stage_ft": round(event_stage_ft, 2) if pd.notna(event_stage_ft) else np.nan,
        "peak_stage_m": round(peak_stage_m, 3) if pd.notna(peak_stage_m) else np.nan,
        "datum_ft_navd88": round(datum_ft, 2) if pd.notna(datum_ft) else np.nan,
        "datum_m_navd88": round(datum_m, 3) if pd.notna(datum_m) else np.nan,
        "datum_code": datum_code,
        "peak_wse_ft_navd88": round(wse_ft, 2) if pd.notna(wse_ft) else np.nan,
        "peak_wse_m_navd88": round(wse_m, 3) if pd.notna(wse_m) else np.nan,
        "event_rank": int(event_rank),
        "n_peaks_record": int(n_peaks),
        "historic_max_cfs": round(hist_max_cfs, 2),
        "historic_max_stage_ft": round(hist_max_stage_ft, 2) if pd.notna(hist_max_stage_ft) else np.nan,
        "n_paired_stage_peaks": int(n_meas),
        "rating_a_cfs": round(rating_a, 4) if pd.notna(rating_a) else np.nan,
        "rating_b": round(rating_b, 4) if pd.notna(rating_b) else np.nan,
        "rating_h0_ft": round(rating_h0_ft, 3) if pd.notna(rating_h0_ft) else np.nan
    })

marks_df = pd.DataFrame(rows_marks)
out_csv = out("surface_water_marks.csv")
marks_df.to_csv(out_csv, index=False)

all_peaks_df = pd.concat(all_peaks_list, ignore_index=True)
all_peaks_df.to_csv(out("annual_peaks_history.csv"), index=False)

prim = marks_df[marks_df["site"] == primary_site].iloc[0] if (marks_df["site"] == primary_site).any() else marks_df.iloc[0]
complete({
    "output_file": out_csv,
    "primary_site": str(prim["site"]),
    "peak_stage_ft": float(prim["peak_stage_ft"]) if pd.notna(prim["peak_stage_ft"]) else None,
    "peak_stage_m": float(prim["peak_stage_m"]) if pd.notna(prim["peak_stage_m"]) else None,
    "peak_discharge_cfs": float(prim["peak_discharge_cfs"]) if pd.notna(prim["peak_discharge_cfs"]) else None,
    "peak_discharge_cms": float(prim["peak_discharge_cms"]) if pd.notna(prim["peak_discharge_cms"]) else None,
    "peak_wse_ft_navd88": float(prim["peak_wse_ft_navd88"]) if pd.notna(prim["peak_wse_ft_navd88"]) else None,
    "peak_wse_m_navd88": float(prim["peak_wse_m_navd88"]) if pd.notna(prim["peak_wse_m_navd88"]) else None,
    "event_rank": int(prim["event_rank"]),
    "n_peaks_record": int(prim["n_peaks_record"]),
    "n_sites_retrieved": int(len(marks_df))
})
