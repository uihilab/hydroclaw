---
name: hydro-fetch-usgs
description: Fetch USGS NWIS streamflow and groundwater data via REST API.
version: 1.0

inputs:
  - id: site_no
    label: Site Number
    type: string
    required: true
    formats: [USGS Site ID]
    description: The USGS site number.
  - id: start_date
    label: Start Date
    type: string
    required: true
    formats: [YYYY-MM-DD]
    description: Start date for data fetch.
  - id: end_date
    label: End Date
    type: string
    required: true
    formats: [YYYY-MM-DD]
    description: End date for data fetch.
  - id: parameter_cd
    label: Parameter Code
    type: string
    required: false
    formats: [00060, 00065, 72019]
    description: USGS parameter code (e.g. 00060 for streamflow).

outputs:
  - id: usgs_data
    label: USGS Data CSV
    path: Data/raw/usgs/
    format: CSV
    description: Daily or instantaneous values for the specified USGS site.

creates_directories:
  - Data/raw/usgs/

requires:
  skills: []
  packages: [requests, pandas]
  credentials: []
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.streamflow.daily / fetch.streamflow.peaks (hydro-fetch-usgs); water quality and groundwater via find_tools. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill retrieves streamflow, stage, or groundwater depth data from the USGS Water Services REST API and formats it into CSV files.

### What you need before running this skill
1. requests and pandas Python packages installed.
2. Network access to USGS Water Services API.

### What this skill produces
- CSV files containing USGS site data in Data/raw/usgs/

### Directory structure created
```
Data/
  raw/
    usgs/
      ...
```

### Passing output to the next skill
Next skill should read the CSV files from Data/raw/usgs/.

# Fetch USGS Data

A focused skill designed to fetch USGS NWIS streamflow and groundwater data.

## When to use this skill

**Use this skill when:**
- Downloading streamflow (00060), stage (00065), or groundwater depth (72019) from the USGS Water Services REST API.
- Querying site information or retrieving daily/instantaneous values.

**Key features:**
- Accesses USGS Water Services REST API via Python.
- Handles parameterCd codes automatically.

## Quick Start: Fetching Daily Values

```python
import os
import requests
import pandas as pd
from io import StringIO

def fetch_usgs_daily_values(site_no, start_date, end_date, parameter_cd="00060", output_dir="Data/raw/usgs/"):
    """
    Fetches daily values (dv) for a USGS site.
    Default parameter_cd="00060" is streamflow (cfs).
    """
    os.makedirs(output_dir, exist_ok=True)
    
    url = "https://waterdata.usgs.gov/nwis/dv"
    params = {
        "site_no": site_no,
        "cb_" + parameter_cd: "on",
        "format": "rdb",
        "begin_date": start_date,
        "end_date": end_date
    }
    
    response = requests.get(url, params=params)
    response.raise_for_status()
    
    # Process RDB format (skip comment lines starting with #)
    lines = response.text.split('\n')
    data_lines = [line for line in lines if not line.startswith('#')]
    
    if not data_lines:
        raise ValueError("No data returned.")
        
    # The first line after comments is the header, second line is the type definition
    df = pd.read_csv(StringIO('\n'.join(data_lines)), sep='\t', skiprows=[1])
    
    output_path = os.path.join(output_dir, f"usgs_{site_no}_{parameter_cd}.csv")
    df.to_csv(output_path, index=False)
    
    return output_path
```

## Locating Sites with NLDI

To find site numbers by HUC or bounding box, agents can query the Network-Linked Data Index (NLDI) API.

## Agent Best Practices

1. **Use Backend Endpoints:** Use the existing `/api/hydro-data/fetch-usgs-streamflow` backend endpoint when available instead of raw API calls.
2. **Instantaneous vs Daily:** Differentiate between daily values (dv) and instantaneous values (iv). Use iv only for high-resolution event analysis.
3. **Parameter Codes:** Use standard parameterCd codes: `00060`=streamflow, `00065`=stage, `72019`=groundwater depth.
