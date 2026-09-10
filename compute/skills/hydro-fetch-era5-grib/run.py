#!/usr/bin/env python3
"""
hydro-fetch-era5-grib/run.py

Requests the most recent available ERA5T reanalysis grid from the Copernicus
Climate Data Store (CDS) and saves it as GRIB. This is a real async
submit-then-poll job against Copernicus's own queue — cdsapi.Client().retrieve()
blocks this process until CDS has prepared the file, which can take anywhere
from under a minute to tens of minutes depending on their queue load. The
caller (server/routes/hydro-data.js) runs this as a detached background
process and polls a status flag rather than waiting on an HTTP request.

Env vars:
  CDS_API_KEY               Copernicus CDS API key (required)
  CDS_API_URL               CDS API root (default: https://cds.climate.copernicus.eu/api)
  SKILL_PARAM_OUTPUT_FILE    absolute path to write the GRIB file to (required)
  SKILL_PARAM_LAG_DAYS       days behind today to request (default: 5 — ERA5T's
                             typical publication lag; requesting "today" directly
                             would fail as the data doesn't exist yet)

Output: single GRIB2 file, total_precipitation + 2m_temperature, North America.
"""
import os
import sys
import json
from pathlib import Path
from datetime import date, timedelta

def emit(obj): print(json.dumps(obj), flush=True)

def main():
    emit({"type": "start", "message": "ERA5 CDS request starting"})

    api_key = os.environ.get('CDS_API_KEY', '')
    if not api_key:
        emit({"type": "error", "message": "CDS_API_KEY is not set"}); sys.exit(1)
    api_url = os.environ.get('CDS_API_URL', 'https://cds.climate.copernicus.eu/api')

    output_file = os.environ.get('SKILL_PARAM_OUTPUT_FILE', '')
    if not output_file:
        emit({"type": "error", "message": "SKILL_PARAM_OUTPUT_FILE is required"}); sys.exit(1)

    lag_days = int(os.environ.get('SKILL_PARAM_LAG_DAYS', '5'))
    target = date.today() - timedelta(days=lag_days)

    try:
        import cdsapi
    except ImportError:
        emit({"type": "error", "message": "cdsapi is not installed in this Python environment (pip install cdsapi)"})
        sys.exit(1)

    out_path = Path(output_file)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    emit({"type": "progress", "message": f"Requesting ERA5 reanalysis for {target.isoformat()} (North America)"})

    client = cdsapi.Client(url=api_url, key=api_key, quiet=True)
    request = {
        'product_type': 'reanalysis',
        'variable': ['total_precipitation', '2m_temperature'],
        'year': str(target.year),
        'month': f'{target.month:02d}',
        'day': f'{target.day:02d}',
        'time': ['00:00', '06:00', '12:00', '18:00'],
        # CDS area order: North, West, South, East
        'area': [55, -130, 20, -60],
        'format': 'grib',
    }

    try:
        client.retrieve('reanalysis-era5-single-levels', request, str(out_path))
    except Exception as e:
        emit({"type": "error", "message": f"CDS request failed: {e}"}); sys.exit(1)

    if not out_path.exists() or out_path.stat().st_size == 0:
        emit({"type": "error", "message": "CDS returned no data"}); sys.exit(1)

    summary = {
        "type": "complete",
        "output_file": str(out_path),
        "date": target.isoformat(),
        "variables": ["total_precipitation", "2m_temperature"],
        "area": "North America",
        "size_bytes": out_path.stat().st_size,
        "claim_result": {
            "file_written": True,
            "non_empty": out_path.stat().st_size > 0,
        }
    }
    emit(summary)

if __name__ == '__main__':
    main()
