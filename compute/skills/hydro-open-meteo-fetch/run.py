#!/usr/bin/env python3
"""
hydro-open-meteo-fetch/run.py

Fetches historical or forecast climate data from the free Open-Meteo API.
No authentication required. ERA5-backed archive covers 1940-present globally.

Env vars:
  SKILL_PARAM_LAT          latitude (required)
  SKILL_PARAM_LON          longitude (required)
  SKILL_PARAM_START        start date YYYY-MM-DD (default: 30 years ago)
  SKILL_PARAM_END          end date YYYY-MM-DD (default: yesterday)
  SKILL_PARAM_VARIABLES    comma-separated variable names (see Open-Meteo docs)
  SKILL_PARAM_OUTPUT_DIR   output directory (default: Data/raw)
  SKILL_PARAM_OUTPUT_NAME  output filename stem (default: open_meteo_{lat}_{lon})

Default variables (all valid daily aggregates in the archive API):
  precipitation_sum, temperature_2m_mean, et0_fao_evapotranspiration
Soil moisture is hourly-only in the archive (soil_moisture_0_to_7cm etc.) and
is not available through this daily fetch.

Output: CSV with columns date + one per variable (renamed for clarity)
"""
import os
import sys
import json
import csv
import urllib.request
import urllib.parse
import urllib.error
from pathlib import Path
from datetime import datetime, timedelta, date

def emit(obj): print(json.dumps(obj), flush=True)

VARIABLE_RENAME = {
    'precipitation_sum':             'precip_mm',
    'temperature_2m_mean':           'temp_c',
    'temperature_2m_max':            'temp_max_c',
    'temperature_2m_min':            'temp_min_c',
    'et0_fao_evapotranspiration':    'pet_mm',
    'soil_moisture_0_to_10cm':       'soil_moisture_m3m3',
    'soil_moisture_0_to_7cm':        'soil_moisture_m3m3',
    'runoff_sum':                    'runoff_mm',
    'surface_runoff_sum':            'surface_runoff_mm',
    'snowfall_sum':                  'snowfall_mm',
    'snow_depth_mean':               'snow_depth_m',
    'shortwave_radiation_sum':       'radiation_mj_m2',
    'wind_speed_10m_mean':           'windspeed_m_s',
    'relative_humidity_2m_mean':     'rh_pct',
    'vapour_pressure_deficit_mean':  'vpd_kpa',
}

def fetch_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'HydroClaw/1.0'})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode('utf-8'))

def main():
    emit({"type": "start", "message": "Open-Meteo fetch starting"})

    lat  = os.environ.get('SKILL_PARAM_LAT', '')
    lon  = os.environ.get('SKILL_PARAM_LON', '')
    if not lat or not lon:
        emit({"type": "error", "message": "SKILL_PARAM_LAT and SKILL_PARAM_LON are required"}); sys.exit(1)

    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except ValueError:
        emit({"type": "error", "message": f"Invalid lat/lon: {lat}, {lon}"}); sys.exit(1)

    today = date.today()
    if os.environ.get('SKILL_PARAM_CHECK_ONLY', '').lower() in ('1', 'true', 'yes'):
        # The ERA5-based archive spans 1940-01-01 to about 5 days before today, globally.
        s = os.environ.get('SKILL_PARAM_START', '') or '1940-01-01'
        e = os.environ.get('SKILL_PARAM_END', '') or (today - timedelta(days=5)).isoformat()
        latest = (today - timedelta(days=5)).isoformat()
        ok = s >= '1940-01-01' and e <= latest and -90 <= lat_f <= 90 and -180 <= lon_f <= 180
        emit({"type": "complete", "availability": {
            "status": "available" if ok else "partial",
            "detail": f"ERA5-based daily archive 1940-01-01 to {latest}; requested {s} to {e}"}})
        return
    default_start = date(today.year - 30, today.month, today.day).isoformat()
    start_str = os.environ.get('SKILL_PARAM_START', default_start)
    end_str   = os.environ.get('SKILL_PARAM_END',   (today - timedelta(days=1)).isoformat())

    variables_raw = os.environ.get(
        'SKILL_PARAM_VARIABLES',
        'precipitation_sum,temperature_2m_mean,et0_fao_evapotranspiration'
    )
    variables = [v.strip() for v in variables_raw.split(',') if v.strip()]

    out_dir  = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/raw'))
    out_name = os.environ.get('SKILL_PARAM_OUTPUT_NAME', '') or f"open_meteo_{lat_f:.4f}_{lon_f:.4f}"

    emit({"type": "progress", "message": f"Fetching {start_str} to {end_str} at ({lat_f:.4f}, {lon_f:.4f})"})
    emit({"type": "progress", "message": f"Variables: {', '.join(variables)}"})

    # Decide endpoint: archive for historical, forecast for future
    end_date = datetime.strptime(end_str, '%Y-%m-%d').date()
    if end_date < today:
        base_url = 'https://archive-api.open-meteo.com/v1/archive'
        model_note = 'ERA5 reanalysis (archive)'
    else:
        base_url = 'https://api.open-meteo.com/v1/forecast'
        model_note = 'GFS forecast'

    params = {
        'latitude':   str(lat_f),
        'longitude':  str(lon_f),
        'start_date': start_str,
        'end_date':   end_str,
        'daily':      ','.join(variables),
        'timezone':   'auto',
    }
    url = base_url + '?' + urllib.parse.urlencode(params)

    try:
        data = fetch_json(url)
    except urllib.error.HTTPError as e:
        try:
            reason = json.loads(e.read().decode('utf-8')).get('reason', '')
        except Exception:
            reason = ''
        emit({"type": "error", "message": f"Open-Meteo API error {e.code}: {reason or e.reason}"}); sys.exit(1)
    except Exception as e:
        emit({"type": "error", "message": f"Open-Meteo API error: {e}"}); sys.exit(1)

    daily = data.get('daily', {})
    dates = daily.get('time', [])
    if not dates:
        emit({"type": "error", "message": "No data returned from Open-Meteo"}); sys.exit(1)

    emit({"type": "progress", "message": f"Received {len(dates)} days from {model_note}"})

    # Build column mapping: api_name -> friendly_name
    col_map = {}
    for v in variables:
        if v in daily:
            col_map[v] = VARIABLE_RENAME.get(v, v)

    # Write CSV
    out_dir.mkdir(parents=True, exist_ok=True)
    out_csv = out_dir / f"{out_name}.csv"
    friendly_cols = [col_map[v] for v in variables if v in col_map]

    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date'] + friendly_cols)
        for i, d in enumerate(dates):
            row = [d]
            for v in variables:
                if v in col_map:
                    val = daily[v][i] if i < len(daily.get(v, [])) else ''
                    row.append('' if val is None else val)
            writer.writerow(row)

    # Stats for claim checks
    precip_col = daily.get('precipitation_sum', [])
    valid_precip = [x for x in precip_col if x is not None]
    total_precip = sum(valid_precip)
    record_years = len(dates) / 365.25
    all_zero = total_precip == 0

    summary = {
        "type": "complete",
        "output_file": str(out_csv),
        "lat": lat_f,
        "lon": lon_f,
        "start": start_str,
        "end": end_str,
        "record_days": len(dates),
        "record_years": round(record_years, 2),
        "variables": friendly_cols,
        "total_precip_mm": round(total_precip, 1),
        "model": model_note,
        "claim_result": {
            "record_gt_1yr":      record_years >= 1,
            "record_gt_10yr":     record_years >= 10,
            "record_gt_30yr":     record_years >= 30,
            "no_all_zero_precip": not all_zero,
            "record_years":       round(record_years, 2)
        }
    }

    # Save summary
    sum_file = out_dir / f"{out_name}_summary.json"
    with open(sum_file, 'w') as f:
        json.dump(summary, f, indent=2)

    emit(summary)

if __name__ == '__main__':
    main()
