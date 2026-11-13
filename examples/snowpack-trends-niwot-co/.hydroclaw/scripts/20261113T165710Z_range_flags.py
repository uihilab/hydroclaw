
import pandas as pd
import numpy as np
p=inputs()
df=pd.read_csv(p["file"])
dc=p.get("date_col","date")
vc=p.get("file_column") or p.get("column") or p.get("col") or p.get("value_col")
if dc not in df or vc not in df: fail("Missing columns: requested "+str((dc,vc))+"; available "+str(list(df.columns)))
dates=pd.to_datetime(df[dc],errors="coerce")
if dates.isna().any(): fail("Invalid dates in input")
values=pd.to_numeric(df[vc],errors="coerce")

if dates.duplicated().any(): fail("Duplicate dates require review")
df=df.assign(_date=dates,_value=values).sort_values("_date")
v=df["_value"]; delta=v.diff()
negative=v<0
spike=delta.abs()>100
same=(v.eq(v.shift()) & v.gt(0)); run=(~same).cumsum()
flat=same.groupby(run).transform("sum")>=14
flag_cols=[c for c in df.columns if any(t in c.lower() for t in ["flag","quality","qc"])]
flags=pd.DataFrame({"date":df["_date"],"value":v,"negative":negative,"large_daily_change_over_100_mm":spike,"nonzero_flat_run_at_least_14_days":flat})
f=out("range_flags.csv"); flags.to_csv(f,index=False)
if negative.any(): fail("Negative SWE detected; review range_flags.csv before analysis")
complete({"output_file":f,"file":f,"negative_count":int(negative.sum()),"spike_flag_count":int(spike.sum()),"flatline_flag_count":int(flat.sum()),"provider_flag_columns":flag_cols,"provider_flags_available":bool(flag_cols),"policy":"Diagnostic flags only; no interpolation or removal. Thresholds: abs daily change >100 mm; unchanged positive SWE >=14 days."})
