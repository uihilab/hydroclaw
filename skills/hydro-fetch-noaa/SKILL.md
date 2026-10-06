---
name: hydro-fetch-noaa
description: Fetch NOAA products including Drought Monitor and CDO station data.
version: 1.0

inputs:
  - id: station_id
    label: Station ID
    type: string
    required: false
    formats: [GHCND ID]
    description: Station ID for CDO data.
  - id: start_date
    label: Start Date
    type: string
    required: false
    formats: [YYYY-MM-DD]
    description: Start date for CDO data.
  - id: end_date
    label: End Date
    type: string
    required: false
    formats: [YYYY-MM-DD]
    description: End date for CDO data.
  - id: date_str
    label: Date String
    type: string
    required: false
    formats: [YYYYMMDD]
    description: Date string for Drought Monitor data.

outputs:
  - id: cdo_data
    label: CDO Station Data
    path: Data/raw/noaa/
    format: CSV
    description: Daily summaries from a specific station.
  - id: drought_data
    label: Drought Monitor Data
    path: Data/raw/noaa/
    format: GeoJSON
    description: US Drought Monitor weekly GeoJSON.

creates_directories:
  - Data/raw/noaa/

requires:
  skills: []
  packages: [requests, pandas, geopandas]
  credentials: [NOAA CDO API token]
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.climate.station (py-meteostat) or js-hydrolang-data. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill fetches daily weather station summaries from the NOAA CDO API and weekly US Drought Monitor spatial data, saving them as CSV and GeoJSON files respectively.

### What you need before running this skill
1. NOAA CDO API token for station data.
2. requests, pandas, and geopandas packages installed.

### What this skill produces
- CSV files for station data in Data/raw/noaa/
- GeoJSON files for Drought Monitor data in Data/raw/noaa/

### Directory structure created
```
Data/
  raw/
    noaa/
      ...
```

### Passing output to the next skill
Next skill should read the CSV or GeoJSON files from Data/raw/noaa/.

# Fetch NOAA Data

A focused skill designed to fetch various NOAA products.

## When to use this skill

**Use this skill when:**
- Downloading US Drought Monitor weekly GeoJSON from droughtmonitor.unl.edu.
- Querying the NOAA Atlas 14 point query API for precipitation frequency estimates.
- Fetching station data via the CDO (Climate Data Online) API.

**Key features:**
- Access to multiple NOAA/NWS APIs.
- Outputs standardized formats (GeoJSON/CSV).

## Credentials Required

For the CDO API, a user must acquire an API token:
1. Request a token from https://www.ncdc.noaa.gov/cdo-web/token.
2. Provide it as a header in requests.

## Quick Start: CDO API

```python
import os
import requests
import pandas as pd

def fetch_cdo_station_data(station_id, start_date, end_date, token, output_dir="Data/raw/noaa/"):
    """Fetches daily summaries from a specific station using the CDO API."""
    os.makedirs(output_dir, exist_ok=True)
    
    url = "https://www.ncdc.noaa.gov/cdo-web/api/v2/data"
    headers = {"token": token}
    params = {
        "datasetid": "GHCND",
        "stationid": station_id,
        "startdate": start_date,
        "enddate": end_date,
        "limit": 1000
    }
    
    response = requests.get(url, headers=headers, params=params)
    response.raise_for_status()
    
    data = response.json().get('results', [])
    df = pd.DataFrame(data)
    
    output_path = os.path.join(output_dir, f"cdo_{station_id.replace(':', '_')}.csv")
    df.to_csv(output_path, index=False)
    
    return output_path
```

## Quick Start: Drought Monitor GeoJSON

```python
import os
import requests

def fetch_drought_monitor(date_str, output_dir="Data/raw/noaa/"):
    """
    Fetches US Drought Monitor GeoJSON.
    date_str format: YYYYMMDD
    """
    os.makedirs(output_dir, exist_ok=True)
    
    # Example URL for weekly shapefiles/geojson
    url = f"https://droughtmonitor.unl.edu/data/json/usdm_{date_str}.json"
    
    response = requests.get(url)
    response.raise_for_status()
    
    output_path = os.path.join(output_dir, f"usdm_{date_str}.geojson")
    with open(output_path, 'w') as f:
        f.write(response.text)
        
    return output_path
```

## Agent Best Practices

1. **Use Backend Endpoints:** Use the `/api/hydro-data/fetch-drought-monitor` backend endpoint for Drought Monitor tasks if available in the ecosystem.
2. **Handle Pagination:** For the CDO API, handle pagination correctly using the `offset` parameter if returning more than 1000 records.
3. **Output Storage:** Save outputs as GeoJSON or CSV in `Data/raw/noaa/`.
