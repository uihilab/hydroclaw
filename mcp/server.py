"""
server.py — HydroSuiteAnalysis MCP Server
==========================================
Exposes 12 tools to any MCP-compatible host (Claude Desktop, Cursor, HydroClaw, etc.).

Run:
    python mcp/server.py

Environment variables (set in .env or shell before running):
    HYDRO_SCRIPTS_DIR   Path to the HydroSuiteAnalysis/scripts/ directory.
                        Defaults to ../scripts relative to this file (works when
                        run from the HydroSuiteAnalysis project root).
    HYDRO_DATA_DIR      Path to the root data directory containing aorc/ and nldas/
                        subdirectories.  Required for data-loading tools.

Config in claude_desktop_config.json:
    {
      "mcpServers": {
        "hydrosuit": {
          "command": "python",
          "args": ["C:/path/to/mcp/server.py"],
          "env": {
            "HYDRO_SCRIPTS_DIR": "C:/Users/cerazoramirez/Documents/HydroSuiteAnalysis/scripts",
            "HYDRO_DATA_DIR": "D:/hydro-data"
          }
        }
      }
    }
"""

import os, sys, json, glob, re, asyncio, traceback
import numpy as np
import pandas as pd

# ── Path setup ─────────────────────────────────────────────────────────────────
_MCP_DIR  = os.path.dirname(os.path.abspath(__file__))
_ROOT     = os.path.dirname(_MCP_DIR)

# Allow overriding the scripts directory via env var so this server is not
# coupled to a single machine path.  Falls back to the sibling scripts/ dir.
_SCRIPTS_DIR = os.environ.get('HYDRO_SCRIPTS_DIR', os.path.join(_ROOT, 'scripts'))

sys.path.insert(0, _ROOT)
sys.path.insert(0, _SCRIPTS_DIR)
sys.path.insert(0, os.path.join(_SCRIPTS_DIR, '..', 'notebooks'))  # ext_config

from mcp.server import Server
from mcp.server.stdio import stdio_server
from mcp import types
from mcp.server.models import InitializationOptions
import mcp.server.stdio

from catalog import catalog
from pipeline.loaders import load_period, load_spatial_grid, _date_from_aorc, _date_from_nldas
from pipeline.et_calc  import compute_et0_series, et0_sensitivity
from pipeline import stats as ST
from ext_config import EXT


server = Server("hydrosuit-analysis")


# ══════════════════════════════════════════════════════════════════════════════
# TOOL REGISTRY
# ══════════════════════════════════════════════════════════════════════════════

@server.list_tools()
async def list_tools() -> list[types.Tool]:
    return [

        # ── Discovery ──────────────────────────────────────────────────────────
        types.Tool(
            name="list_datasets",
            description=(
                "List all registered meteorological forcing datasets. "
                "Returns id, name, variables, date range, file count, and location for each."
            ),
            inputSchema={"type": "object", "properties": {}, "required": []},
        ),

        types.Tool(
            name="dataset_info",
            description=(
                "Get full details of one dataset: all variables with units, conversions, "
                "descriptions, spatial extent, and temporal coverage."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string",
                                   "description": "Dataset ID, e.g. 'nldas' or 'aorc'"}
                },
                "required": ["dataset_id"],
            },
        ),

        types.Tool(
            name="search_datasets",
            description=(
                "Search registered datasets by keyword. Matches against id, name, "
                "description, and variable names. Returns matching dataset summaries."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "query": {"type": "string",
                              "description": "Search term, e.g. 'precipitation' or 'wind'"}
                },
                "required": ["query"],
            },
        ),

        types.Tool(
            name="check_availability",
            description=(
                "Check how many files are available for a dataset within a date range. "
                "Reports file count, first/last date, and any obviously missing periods."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "start":      {"type": "string", "description": "YYYY-MM-DD"},
                    "end":        {"type": "string", "description": "YYYY-MM-DD"},
                },
                "required": ["dataset_id", "start", "end"],
            },
        ),

        # ── Data loading ───────────────────────────────────────────────────────
        types.Tool(
            name="load_timeseries",
            description=(
                "Load a daily spatial-mean time series for one variable from one dataset. "
                "Returns a JSON array of {date, value} objects. Unit conversions applied automatically."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "variable":   {"type": "string",
                                   "description": "Standard variable name: precip, temp, shortwave, "
                                                  "longwave, pressure, specific_humidity, u_wind, v_wind"},
                    "start":  {"type": "string", "description": "YYYY-MM-DD"},
                    "end":    {"type": "string", "description": "YYYY-MM-DD"},
                },
                "required": ["dataset_id", "variable", "start", "end"],
            },
        ),

        # ── Statistics ─────────────────────────────────────────────────────────
        types.Tool(
            name="compute_stats",
            description=(
                "Compute descriptive statistics and trend test for one variable "
                "from one dataset over a given period. Returns mean, std, min, max, CV, "
                "Mann-Kendall p-value, Sen's slope, and seasonal breakdown (DJF/MAM/JJA/SON)."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "variable":   {"type": "string"},
                    "start":      {"type": "string", "description": "YYYY-MM-DD"},
                    "end":        {"type": "string", "description": "YYYY-MM-DD"},
                },
                "required": ["dataset_id", "variable", "start", "end"],
            },
        ),

        types.Tool(
            name="compare_datasets",
            description=(
                "Compare the same variable from two datasets. Returns bias metrics "
                "(RMSE, Pearson r, MAE, PBias) for the full period and each season. "
                "AORC is always treated as the reference unless overridden."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_ref":  {"type": "string", "description": "Reference dataset ID (default: aorc)"},
                    "dataset_eval": {"type": "string", "description": "Evaluated dataset ID (default: nldas)"},
                    "variable":     {"type": "string"},
                    "start":        {"type": "string", "description": "YYYY-MM-DD"},
                    "end":          {"type": "string", "description": "YYYY-MM-DD"},
                },
                "required": ["dataset_ref", "dataset_eval", "variable", "start", "end"],
            },
        ),

        types.Tool(
            name="compute_et0",
            description=(
                "Compute daily FAO-56 Penman-Monteith reference ET₀ (mm/day) for one dataset. "
                "Requires the dataset to have all 8 variables (et0_capable=true). "
                "Returns monthly means and annual totals."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "start":      {"type": "string", "description": "YYYY-MM-DD"},
                    "end":        {"type": "string", "description": "YYYY-MM-DD"},
                    "lat_deg":    {"type": "number",
                                   "description": "Latitude for Ra calculation (default 31.0 = Louisiana)"},
                },
                "required": ["dataset_id", "start", "end"],
            },
        ),

        types.Tool(
            name="et0_sensitivity",
            description=(
                "Decompose ET₀ bias between two datasets into contributions from each "
                "input variable. Swaps one variable at a time from ref to eval and measures "
                "the resulting ET₀ change. Answers: which variable drives ET₀ discrepancy?"
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_ref":  {"type": "string", "description": "Reference dataset (e.g. aorc)"},
                    "dataset_eval": {"type": "string", "description": "Evaluated dataset (e.g. nldas)"},
                    "start":        {"type": "string", "description": "YYYY-MM-DD"},
                    "end":          {"type": "string", "description": "YYYY-MM-DD"},
                    "lat_deg":      {"type": "number", "description": "Latitude (default 31.0)"},
                },
                "required": ["dataset_ref", "dataset_eval", "start", "end"],
            },
        ),

        types.Tool(
            name="circular_seasonal",
            description=(
                "Compute circular statistics for the seasonal composition of a variable. "
                "Returns: mean day-of-year (when is the peak?), mean resultant length R "
                "(0=uniform year-round, 1=highly concentrated), and circular variance. "
                "Compare two datasets to see if they agree on seasonal timing."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "variable":   {"type": "string"},
                    "start":      {"type": "string", "description": "YYYY-MM-DD"},
                    "end":        {"type": "string", "description": "YYYY-MM-DD"},
                },
                "required": ["dataset_id", "variable", "start", "end"],
            },
        ),

        # ── Pipeline ───────────────────────────────────────────────────────────
        types.Tool(
            name="run_analysis",
            description=(
                "Run one or more analysis phases of the full pipeline for a given period. "
                "Phases: climatology, bias, et0, extremes, circular_seasonal, trends. "
                "Results are saved to the external drive and paths are returned."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "phase":    {"type": "string",
                                 "description": "Phase name: climatology | bias | et0 | extremes | circular_seasonal | trends | all"},
                    "start":    {"type": "string", "description": "YYYY-MM-DD"},
                    "end":      {"type": "string", "description": "YYYY-MM-DD"},
                    "label":    {"type": "string",
                                 "description": "Output folder label, e.g. 'annual/2008' or 'decade_2001_2010'"},
                },
                "required": ["phase", "start", "end", "label"],
            },
        ),

        types.Tool(
            name="get_results",
            description=(
                "Read a results table (CSV) from a previous pipeline run and return "
                "its contents as structured text. Useful for interpreting analysis outputs."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "period":     {"type": "string",
                                   "description": "Period label, e.g. 'annual/2008' or 'decade_2001_2010'"},
                    "table_name": {"type": "string",
                                   "description": "CSV filename, e.g. 'bias_metrics.csv', 'et0_sensitivity.csv'"},
                },
                "required": ["period", "table_name"],
            },
        ),
    ]


# ══════════════════════════════════════════════════════════════════════════════
# TOOL IMPLEMENTATIONS
# ══════════════════════════════════════════════════════════════════════════════

def _ok(data) -> list[types.TextContent]:
    return [types.TextContent(type="text", text=json.dumps(data, indent=2, default=str))]

def _err(msg: str) -> list[types.TextContent]:
    return [types.TextContent(type="text", text=json.dumps({"error": msg}, indent=2))]

def _load_df_for_dataset(ds_id: str, start: str, end: str) -> pd.DataFrame:
    """Load all variables for one dataset into a DataFrame with standard-named columns."""
    entry = catalog.get(ds_id)
    # Build a single-dataset DataFrame using loaders.load_period logic
    import glob as _glob, re as _re, xarray as _xr
    files = sorted(_glob.glob(os.path.join(entry.location, entry.file_pattern)))
    t0, t1 = pd.to_datetime(start), pd.to_datetime(end)
    rows = []
    for fp in files:
        m = _re.search(entry.date_regex, os.path.basename(fp))
        if not m: continue
        date = pd.to_datetime(m.group(1), format=entry.date_format)
        if not (t0 <= date <= t1): continue
        row = {'date': date}
        try:
            with _xr.open_dataset(fp) as ds:
                for std_name, vspec in entry.variables.items():
                    if vspec.raw_name not in ds: continue
                    arr = ds[vspec.raw_name].values.astype(float)
                    arr = arr[np.isfinite(arr)]
                    if arr.size == 0: continue
                    val = float(arr.mean())
                    # Apply conversion
                    if vspec.conversion:
                        op, factor = vspec.conversion.split(':')
                        f = float(factor)
                        if op == 'multiply': val *= f
                        elif op == 'divide':   val /= f
                        elif op == 'subtract': val -= f
                        elif op == 'add':      val += f
                    row[std_name] = val
        except Exception:
            pass
        # Derived: wind
        if 'u_wind' in row and 'v_wind' in row:
            ws10 = float(np.sqrt(row['u_wind']**2 + row['v_wind']**2))
            row['wind_speed'] = ws10
            row['wind_2m'] = ws10 * (4.87 / np.log(67.8 * 10 - 5.42))
        rows.append(row)
    df = pd.DataFrame(rows).set_index('date').sort_index() if rows else pd.DataFrame()
    df.index = pd.to_datetime(df.index)
    return df


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[types.TextContent]:
    try:
        # ── list_datasets ──────────────────────────────────────────────────────
        if name == "list_datasets":
            return _ok(catalog.list())

        # ── dataset_info ───────────────────────────────────────────────────────
        elif name == "dataset_info":
            e = catalog.get(arguments["dataset_id"])
            info = e.to_summary()
            info['variable_details'] = {
                k: {
                    'raw_name'   : v.raw_name,
                    'units_raw'  : v.units_raw,
                    'units_out'  : v.units_out,
                    'conversion' : v.conversion,
                    'description': v.description,
                }
                for k, v in e.variables.items()
            }
            info['derived'] = e.derived
            return _ok(info)

        # ── search_datasets ────────────────────────────────────────────────────
        elif name == "search_datasets":
            return _ok(catalog.search(arguments["query"]))

        # ── check_availability ─────────────────────────────────────────────────
        elif name == "check_availability":
            e     = catalog.get(arguments["dataset_id"])
            start = pd.to_datetime(arguments["start"])
            end   = pd.to_datetime(arguments["end"])
            files = sorted(glob.glob(os.path.join(e.location, e.file_pattern)))
            in_range = []
            for fp in files:
                m = re.search(e.date_regex, os.path.basename(fp))
                if m:
                    d = pd.to_datetime(m.group(1), format=e.date_format)
                    if start <= d <= end:
                        in_range.append(d)
            expected = (end - start).days + 1
            pct = round(len(in_range) / expected * 100, 1) if expected else 0
            return _ok({
                "dataset_id"    : e.id,
                "period"        : f"{arguments['start']} to {arguments['end']}",
                "expected_days" : expected,
                "files_found"   : len(in_range),
                "coverage_pct"  : pct,
                "first_file"    : str(in_range[0].date()) if in_range else None,
                "last_file"     : str(in_range[-1].date()) if in_range else None,
                "location"      : e.location,
                "drive_online"  : os.path.exists(e.location),
            })

        # ── load_timeseries ────────────────────────────────────────────────────
        elif name == "load_timeseries":
            ds_id = arguments["dataset_id"]
            var   = arguments["variable"]
            df    = _load_df_for_dataset(ds_id, arguments["start"], arguments["end"])
            if df.empty or var not in df.columns:
                return _err(f"Variable '{var}' not found in {ds_id} for this period. "
                            f"Available: {list(df.columns)}")
            series = df[var].dropna()
            result = {
                "dataset_id" : ds_id,
                "variable"   : var,
                "units"      : catalog.get(ds_id).variables[var].units_out if var in catalog.get(ds_id).variables else "derived",
                "n_days"     : len(series),
                "mean"       : round(float(series.mean()), 4),
                "records"    : [{"date": str(d.date()), "value": round(v, 4)}
                                for d, v in series.items()]
            }
            return _ok(result)

        # ── compute_stats ──────────────────────────────────────────────────────
        elif name == "compute_stats":
            df  = _load_df_for_dataset(arguments["dataset_id"], arguments["start"], arguments["end"])
            var = arguments["variable"]
            if var not in df.columns:
                return _err(f"Variable '{var}' not available. Got: {list(df.columns)}")
            s = df[var].dropna()
            mk = ST.mann_kendall(s.resample('ME').mean())
            seasons = ST.seasonal_split(df)
            seasonal_means = {sn: round(float(sd[var].mean()), 4) if var in sd else None
                              for sn, sd in seasons.items()}
            return _ok({
                "dataset_id"     : arguments["dataset_id"],
                "variable"       : var,
                "period"         : f"{arguments['start']} to {arguments['end']}",
                "n_days"         : int(s.count()),
                "mean"           : round(float(s.mean()), 4),
                "std"            : round(float(s.std()),  4),
                "cv"             : round(float(s.std() / s.mean()), 4) if s.mean() else None,
                "min"            : round(float(s.min()),  4),
                "max"            : round(float(s.max()),  4),
                "p10"            : round(float(s.quantile(0.10)), 4),
                "p90"            : round(float(s.quantile(0.90)), 4),
                "seasonal_means" : seasonal_means,
                "trend"          : mk,
            })

        # ── compare_datasets ───────────────────────────────────────────────────
        elif name == "compare_datasets":
            start, end = arguments["start"], arguments["end"]
            var  = arguments["variable"]
            ref  = arguments.get("dataset_ref",  "aorc")
            eval_= arguments.get("dataset_eval", "nldas")
            df_r = _load_df_for_dataset(ref,  start, end)
            df_e = _load_df_for_dataset(eval_, start, end)
            if var not in df_r.columns or var not in df_e.columns:
                return _err(f"Variable '{var}' missing in one or both datasets.")
            both = df_r[[var]].join(df_e[[var]], lsuffix='_ref', rsuffix='_eval').dropna()
            seasons = ST.seasonal_split(both)
            overall = ST.bias_metrics(both[f'{var}_ref'].values, both[f'{var}_eval'].values)
            seasonal_metrics = {}
            for sn, sd in seasons.items():
                if f'{var}_ref' in sd and f'{var}_eval' in sd and len(sd) > 5:
                    seasonal_metrics[sn] = ST.bias_metrics(sd[f'{var}_ref'].values,
                                                           sd[f'{var}_eval'].values)
            return _ok({
                "reference"   : ref,
                "evaluated"   : eval_,
                "variable"    : var,
                "period"      : f"{start} to {end}",
                "overlap_days": int(both.shape[0]),
                "overall"     : overall,
                "seasonal"    : seasonal_metrics,
            })

        # ── compute_et0 ────────────────────────────────────────────────────────
        elif name == "compute_et0":
            ds_id   = arguments["dataset_id"]
            lat_deg = float(arguments.get("lat_deg", 31.0))
            entry   = catalog.get(ds_id)
            if not entry.et0_capable:
                return _err(f"{ds_id} is not ET0-capable (missing variables).")
            df = _load_df_for_dataset(ds_id, arguments["start"], arguments["end"])
            # Rename columns to match pipeline suffix convention
            df_renamed = df.copy()
            for col in list(df.columns):
                df_renamed[f'{col}_{ds_id}'] = df_renamed[col]
            df_renamed[f'wind_2m_{ds_id}'] = df_renamed.get('wind_2m', pd.Series(dtype=float))
            et0 = compute_et0_series(df_renamed, ds_id, lat_deg)
            monthly = et0.resample('ME').mean().round(3)
            annual  = et0.resample('YE').sum().round(1)
            return _ok({
                "dataset_id"  : ds_id,
                "lat_deg"     : lat_deg,
                "n_days"      : int(et0.count()),
                "mean_mm_day" : round(float(et0.mean()), 3),
                "monthly_mean": {str(k.date()): v for k, v in monthly.items()},
                "annual_total_mm": {str(k.year): v for k, v in annual.items()},
            })

        # ── et0_sensitivity ────────────────────────────────────────────────────
        elif name == "et0_sensitivity":
            ref_id  = arguments.get("dataset_ref",  "aorc")
            eval_id = arguments.get("dataset_eval", "nldas")
            lat_deg = float(arguments.get("lat_deg", 31.0))
            start, end = arguments["start"], arguments["end"]
            df_r = _load_df_for_dataset(ref_id,  start, end)
            df_e = _load_df_for_dataset(eval_id, start, end)
            # Merge into single DF with suffixes
            combined = pd.DataFrame(index=df_r.index.union(df_e.index))
            for col in df_r.columns: combined[f'{col}_{ref_id}']  = df_r[col]
            for col in df_e.columns: combined[f'{col}_{eval_id}'] = df_e[col]
            sens = et0_sensitivity(combined, ref=ref_id, eval_=eval_id, lat_deg=lat_deg)
            return _ok({
                "reference": ref_id,
                "evaluated": eval_id,
                "period"   : f"{start} to {end}",
                "sensitivity_by_variable": sens.to_dict('records'),
            })

        # ── circular_seasonal ──────────────────────────────────────────────────
        elif name == "circular_seasonal":
            df  = _load_df_for_dataset(arguments["dataset_id"], arguments["start"], arguments["end"])
            var = arguments["variable"]
            if var not in df.columns:
                return _err(f"Variable '{var}' not found. Available: {list(df.columns)}")
            s    = df[var].dropna()
            doys = s.index.day_of_year.values
            cs   = ST.circular_mean_doy(np.maximum(s.values, 0), doys)
            return _ok({
                "dataset_id"        : arguments["dataset_id"],
                "variable"          : var,
                "period"            : f"{arguments['start']} to {arguments['end']}",
                **cs,
                "interpretation": (
                    f"Peak seasonal signal around DOY {cs.get('mean_doy','?'):.0f} "
                    f"(R={cs.get('R','?'):.2f}; "
                    f"{'highly concentrated' if cs.get('R',0) > 0.5 else 'spread across year'})"
                ) if cs.get('mean_doy') else "Insufficient data",
            })

        # ── run_analysis ───────────────────────────────────────────────────────
        elif name == "run_analysis":
            import subprocess
            phase = arguments["phase"]
            start = arguments["start"]
            end   = arguments["end"]
            label = arguments["label"]
            cmd = [sys.executable,
                   os.path.join(_ROOT, 'scripts', 'run_pipeline.py'),
                   '--year', start[:4]] if label.startswith('annual') else \
                  [sys.executable,
                   os.path.join(_ROOT, 'scripts', 'run_pipeline.py'),
                   '--full']
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
            out_dir = EXT.results_dir(label)
            figs = glob.glob(os.path.join(out_dir, 'figures', '*.png'))
            tbls = glob.glob(os.path.join(out_dir, 'tables',  '*.csv'))
            return _ok({
                "status"      : "success" if result.returncode == 0 else "error",
                "label"       : label,
                "figures"     : [os.path.basename(f) for f in figs],
                "tables"      : [os.path.basename(f) for f in tbls],
                "results_dir" : out_dir,
                "stderr_tail" : result.stderr[-500:] if result.returncode != 0 else "",
            })

        # ── get_results ────────────────────────────────────────────────────────
        elif name == "get_results":
            period = arguments["period"]
            table  = arguments["table_name"]
            path   = EXT.tbl_path(period, table)
            if not os.path.exists(path):
                avail = glob.glob(os.path.join(EXT.results_dir(period), 'tables', '*.csv'))
                return _err(f"Table '{table}' not found. Available: {[os.path.basename(f) for f in avail]}")
            df = pd.read_csv(path)
            return _ok({
                "period"     : period,
                "table"      : table,
                "rows"       : len(df),
                "columns"    : list(df.columns),
                "data"       : df.round(4).to_dict('records'),
            })

        else:
            return _err(f"Unknown tool: {name}")

    except Exception as e:
        return _err(f"{type(e).__name__}: {e}\n{traceback.format_exc()}")


# ══════════════════════════════════════════════════════════════════════════════
# ENTRY POINT
# ══════════════════════════════════════════════════════════════════════════════
async def main():
    async with stdio_server() as (read_stream, write_stream):
        await server.run(
            read_stream,
            write_stream,
            InitializationOptions(
                server_name    = "hydrosuit-analysis",
                server_version = "1.0.0",
                capabilities   = server.get_capabilities(
                    notification_options = None,
                    experimental_capabilities = {},
                ),
            ),
        )

if __name__ == "__main__":
    asyncio.run(main())
