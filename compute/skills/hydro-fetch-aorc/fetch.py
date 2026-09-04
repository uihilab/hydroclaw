"""
hydro-fetch-aorc/fetch.py
=========================
AORC 1-km bulk download and Southern-states clip.
Adapted from HydroSuiteAnalysis/scripts/retrieval/aorc/download_aorc_20yr_external.py

Invoked by hydro-fetch.js route via:
    python fetch.py '<json_payload>'

Payload schema:
    {
        "dataDir":   "/abs/path/to/Data/raw/aorc",   # required
        "yearStart": 2000,                            # required
        "yearEnd":   2020,                            # required
        "bbox": {                                     # optional, defaults to Southern US
            "lonMin": -109.0, "lonMax": -75.0,
            "latMin": 24.5,   "latMax": 38.0
        },
        "skipRaw":  false,   # skip S3 download, only clip existing Zarr
        "skipClip": false    # skip clip step, only download raw
    }

Output: JSON lines on stdout (type: start|year_start|progress|skip|error|year_summary|complete)
"""

import os
import sys
import json
import time
import traceback
from datetime import datetime, timedelta

def emit(type_, **kwargs):
    """Write a structured JSON progress line to stdout."""
    print(json.dumps({"type": type_, **kwargs}), flush=True)


def run(payload):
    data_dir  = payload.get("dataDir")
    year_start = int(payload.get("yearStart", 0))
    year_end   = int(payload.get("yearEnd",   0))

    if not data_dir:
        emit("error", message="dataDir is required")
        sys.exit(1)
    if not year_start or not year_end:
        emit("error", message="yearStart and yearEnd are required")
        sys.exit(1)
    if year_start > year_end:
        emit("error", message="yearStart must be <= yearEnd")
        sys.exit(1)

    bbox = payload.get("bbox", {
        "lonMin": -109.0, "lonMax": -75.0,
        "latMin":   24.5, "latMax":  38.0
    })
    skip_raw  = payload.get("skipRaw",  False)
    skip_clip = payload.get("skipClip", False)

    raw_dir  = os.path.join(data_dir, "raw")
    proc_dir = os.path.join(data_dir, "processed")
    os.makedirs(raw_dir,  exist_ok=True)
    os.makedirs(proc_dir, exist_ok=True)

    # Delay import so missing deps emit a clean error
    try:
        import s3fs
        import xarray as xr
        import numpy as np
    except ImportError as e:
        emit("error", message=f"Missing dependency: {e}. Run: pip install s3fs xarray numpy")
        sys.exit(1)

    total_years = year_end - year_start + 1
    grand_ok = grand_err = 0

    VARS_MAP = {
        "APCP_surface"          : ("precip",            "sum"),
        "TMP_2maboveground"     : ("temp",              "mean"),
        "SPFH_2maboveground"    : ("specific_humidity", "mean"),
        "DLWRF_surface"         : ("longwave",          "mean"),
        "DSWRF_surface"         : ("shortwave",         "mean"),
        "PRES_surface"          : ("pressure",          "mean"),
        "UGRD_10maboveground"   : ("u_wind",            "mean"),
        "VGRD_10maboveground"   : ("v_wind",            "mean"),
    }

    # Broad S3 bbox for initial slice (reduces lazy-load size)
    BBOX_SOUTH = dict(lat_min=bbox["latMin"], lat_max=bbox["latMax"],
                      lon_min=bbox["lonMin"], lon_max=bbox["lonMax"])

    emit("start", yearStart=year_start, yearEnd=year_end,
         totalYears=total_years, rawDir=raw_dir, procDir=proc_dir)

    fs_s3 = s3fs.S3FileSystem(anon=True)

    for year in range(year_start, year_end + 1):
        days = [datetime(year, 1, 1) + timedelta(days=i)
                for i in range(366 if _is_leap(year) else 365)
                if (datetime(year, 1, 1) + timedelta(days=i)).year == year]

        emit("year_start", year=year, totalDays=len(days))

        ds_south = None
        if not skip_raw:
            url = f"s3://noaa-nws-aorc-v1-1-1km/{year}.zarr"
            emit("progress", year=year, step="connect", message=f"Connecting to {url}")
            try:
                ds_year = xr.open_dataset(
                    url, engine="zarr",
                    backend_kwargs={"storage_options": {"anon": True}}
                )
                ds_south = ds_year.sel(
                    latitude =slice(BBOX_SOUTH["lat_min"], BBOX_SOUTH["lat_max"]),
                    longitude=slice(BBOX_SOUTH["lon_min"], BBOX_SOUTH["lon_max"]),
                )
                emit("progress", year=year, step="connected",
                     dims=dict(ds_south.dims))
            except Exception as exc:
                emit("error", year=year, step="connect", message=str(exc))
                ds_south = None

        raw_ok = raw_err = raw_skip = 0
        clip_ok = clip_err = clip_skip = 0
        gaps = []

        for idx, day in enumerate(days):
            day_str  = day.strftime("%Y%m%d")
            zarr_out = os.path.join(raw_dir,  f"aorc_{day_str}_south.zarr")
            nc_out   = os.path.join(proc_dir, f"aorc_{day_str}_south_states.nc")
            day_num  = idx + 1

            # ── Step 1: Download raw Zarr ──────────────────────────────────────
            if not skip_raw and ds_south is not None:
                if os.path.exists(zarr_out):
                    emit("skip", day=day_str, index=day_num, total=len(days),
                         step="raw", path=zarr_out)
                    raw_skip += 1
                else:
                    t0 = time.time()
                    try:
                        t_s = day
                        t_e = day + timedelta(hours=23)
                        ds_day = ds_south.sel(time=slice(t_s, t_e))
                        if ds_day.time.size == 0:
                            emit("error", day=day_str, step="raw",
                                 message="No hourly data on S3 for this day")
                            raw_err += 1
                            gaps.append(day_str)
                            continue

                        lats = ds_day.latitude.values
                        lons = ds_day.longitude.values

                        import pandas as pd
                        ds_out = __import__("xarray").Dataset(coords={
                            "time"     : [pd.to_datetime(day_str, format="%Y%m%d")],
                            "latitude" : lats,
                            "longitude": lons,
                        })
                        for zarr_var, (out_name, method) in VARS_MAP.items():
                            if zarr_var not in ds_day:
                                continue
                            da  = ds_day[zarr_var].load()
                            agg = da.sum("time", keep_attrs=True) if method == "sum" \
                                else da.mean("time", keep_attrs=True)
                            agg.attrs = da.attrs
                            ds_out[out_name] = (("time","latitude","longitude"), [agg.values])
                            ds_out[out_name].attrs = agg.attrs

                        ds_out.to_zarr(zarr_out, mode="w")
                        elapsed = time.time() - t0
                        emit("progress", day=day_str, index=day_num, total=len(days),
                             step="raw", elapsed=round(elapsed, 1), status="ok")
                        raw_ok += 1

                    except Exception as exc:
                        emit("error", day=day_str, step="raw", message=str(exc))
                        raw_err += 1
                        gaps.append(day_str)
                        continue

            # ── Step 2: Clip raw Zarr → NetCDF ────────────────────────────────
            if not skip_clip:
                if os.path.exists(nc_out):
                    emit("skip", day=day_str, index=day_num, total=len(days),
                         step="clip", path=nc_out)
                    clip_skip += 1
                elif os.path.exists(zarr_out):
                    t0 = time.time()
                    try:
                        ds = xr.open_zarr(zarr_out)
                        encoding = {v: {"zlib": True, "complevel": 4}
                                    for v in ds.data_vars}
                        ds.to_netcdf(nc_out, encoding=encoding)
                        elapsed = time.time() - t0
                        emit("progress", day=day_str, index=day_num, total=len(days),
                             step="clip", elapsed=round(elapsed, 1), status="ok")
                        clip_ok += 1
                    except Exception as exc:
                        emit("error", day=day_str, step="clip", message=str(exc))
                        clip_err += 1
                        gaps.append(day_str)
                else:
                    emit("error", day=day_str, step="clip",
                         message="Raw Zarr not found, cannot clip")
                    clip_err += 1
                    gaps.append(day_str)

        year_total = len(days)
        year_success = clip_ok + clip_skip if not skip_clip else raw_ok + raw_skip
        emit("year_summary", year=year,
             rawOk=raw_ok, rawSkip=raw_skip, rawErr=raw_err,
             clipOk=clip_ok, clipSkip=clip_skip, clipErr=clip_err,
             gaps=gaps)

        grand_ok  += year_success
        grand_err += (raw_err + clip_err)

    # ── Write manifest ─────────────────────────────────────────────────────────
    all_days_total = sum(
        366 if _is_leap(y) else 365
        for y in range(year_start, year_end + 1)
    )
    coverage = round((grand_ok / max(all_days_total, 1)) * 100, 1)
    manifest = {
        "dataset":     "aorc-v1.1",
        "period":      {"start": f"{year_start}-01-01", "end": f"{year_end}-12-31"},
        "totalDays":   all_days_total,
        "successful":  grand_ok,
        "failed":      grand_err,
        "coveragePct": coverage,
        "rawDir":      raw_dir,
        "procDir":     proc_dir,
        "generatedAt": datetime.utcnow().isoformat() + "Z",
    }
    manifest_path = os.path.join(data_dir, "manifest.json")
    with open(manifest_path, "w") as f:
        json.dump(manifest, f, indent=2)

    emit("complete", coveragePct=coverage, successful=grand_ok,
         failed=grand_err, manifestPath=manifest_path)
    return manifest


def _is_leap(year):
    return (year % 4 == 0 and year % 100 != 0) or (year % 400 == 0)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"type": "error",
              "message": "Usage: python fetch.py '<json_payload>'"}))
        sys.exit(1)
    payload = json.loads(sys.argv[1])
    run(payload)
