# HydroSuiteAnalysis MCP Server

## What this is
An MCP (Model Context Protocol) server that exposes your hydrometeorological datasets to any LLM with MCP support (Claude Desktop, Cursor, etc.).

## Setup

```bash
# 1. Install the MCP package
pip install mcp pyyaml

# 2. Validate your catalog (checks paths + variables)
python mcp/catalog.py --validate

# 3. Start the server (for testing)
python mcp/server.py
```

## Registering in Claude Desktop

Add to `%APPDATA%/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "hydrosuit": {
      "command": "python",
      "args": ["C:/Users/cerazoramirez/Documents/HydroSuiteAnalysis/mcp/server.py"]
    }
  }
}
```

Restart Claude Desktop. The 12 tools will appear automatically.

## Adding a New Dataset

1. Copy `mcp/datasets/nldas.yaml` → `mcp/datasets/<yourdata>.yaml`
2. Edit the fields:
   - `id`, `name`, `location`, `file_pattern`, `date_regex`, `date_format`
   - `variables`: map standard names to raw names + units + conversions
3. Run `python mcp/catalog.py --validate`
4. Restart the server — all 12 tools now work with the new dataset

No code changes required.

## Available Tools

| Tool | What you can ask |
|---|---|
| `list_datasets` | "What datasets do you have?" |
| `dataset_info` | "Tell me everything about NLDAS" |
| `search_datasets` | "Which datasets have wind data?" |
| `check_availability` | "How many AORC files exist for 2005?" |
| `load_timeseries` | "Load NLDAS precipitation for 2008" |
| `compute_stats` | "Stats for AORC temperature 2001–2010" |
| `compare_datasets` | "Compare NLDAS vs AORC shortwave in summer" |
| `compute_et0` | "Compute ET₀ from AORC for 2010" |
| `et0_sensitivity` | "Which variable drives ET₀ differences?" |
| `circular_seasonal` | "When does NLDAS precipitation peak?" |
| `run_analysis` | "Run the full bias phase for 2008" |
| `get_results` | "Show me the bias_metrics.csv for 2008" |

## Dataset YAML Schema

Minimum required fields:

```yaml
id: mydata
name: "My Dataset"
location: "D:/path/to/files"
file_pattern: "*_mydata.nc"
date_regex: "(\\d{8})_mydata"
date_format: "%Y%m%d"
file_format: netcdf        # netcdf | zarr | csv
et0_capable: false
variables:
  precip:
    raw_name: P
    units_raw: "mm/day"
    units_out: "mm/day"
    conversion: null
```
