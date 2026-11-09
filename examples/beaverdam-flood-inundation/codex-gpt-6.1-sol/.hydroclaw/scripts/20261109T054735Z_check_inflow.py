import pandas as pd
import numpy as np
p = inputs()
df = pd.read_csv(p["file"])
date_candidates = [p.get("date_col", "datetime"), "date", "time", "timestamp", "time_utc"]
dc = next((c for c in date_candidates if c in df.columns), None)
qc = next((c for c in [p.get("flow_col","discharge"), "discharge_m3s", "flow", "value", "00060"] if c in df.columns), None)
if dc is None or qc is None:
    fail("Cannot identify timestamp and discharge columns: " + str(list(df.columns)))
t = pd.to_datetime(df[dc], utc=True, errors="coerce")
q = pd.to_numeric(df[qc], errors="coerce")
a, b = pd.Timestamp(p["start"]), pd.Timestamp(p["end"])
v = pd.DataFrame({"datetime": t, "discharge": q})
v = v.loc[(v.datetime >= a) & (v.datetime <= b)].sort_values("datetime")
if v.empty or v.datetime.duplicated().any():
    fail("Missing inflow or duplicate timestamps; resolve the USGS record before modelling.")
expected = pd.date_range(a,b,freq="15min")
if len(v) != len(expected) or not pd.DatetimeIndex(v.datetime).equals(expected):
    fail("USGS inflow does not cover every 15-minute timestamp in the requested UTC window.")
if v.discharge.isna().any() or not np.isfinite(v.discharge).all() or (v.discharge < 0).any():
    fail("Missing, non-finite or negative discharge; no gap filling or substitution is permitted.")
units = str(p.get("flow_units","")).lower()
if units in ["ft3/s","cfs","ft^3/s"]:
    v.discharge = v.discharge * 0.028316846592
elif units not in ["m3/s","m³/s","cms"]:
    fail("Discharge units must be specified explicitly.")
v["date"] = v.datetime
dest = out("inflow_15min_utc.csv")
v.to_csv(dest,index=False)
peak = v.loc[v.discharge.idxmax()]
complete({"file":dest,"output_file":dest,"flow_col":"discharge","flow_units":"m3/s","date_col":"datetime","n":len(v),"missing_fraction":0.0,"interval_minutes":15,"start":a.isoformat(),"end":b.isoformat(),"peak_discharge_m3s":float(peak.discharge),"peak_time_utc":peak.datetime.isoformat()})
