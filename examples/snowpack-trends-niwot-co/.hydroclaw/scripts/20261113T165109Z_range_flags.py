import json
import numpy as np
import pandas as pd
p=inputs(); d=pd.read_csv(p["file"])
dc=p.get("date_col","date"); vc=p["value_col"]
if dc not in d or vc not in d: fail("Required date/SWE column missing: "+", ".join(d.columns))
d[dc]=pd.to_datetime(d[dc],errors="coerce")
if d[dc].isna().any() or d[dc].duplicated().any(): fail("Invalid or duplicate daily dates")
d=d.sort_values(dc).reset_index(drop=True)
x=pd.to_numeric(d[vc],errors="coerce")
d["flag_missing"]=x.isna()
d["flag_negative"]=x.lt(float(p.get("min",0)))
delta=x.diff().where(d[dc].diff().dt.days.eq(1))
sd=delta.std()
d["flag_spike"]=delta.abs().gt(float(p.get("spike_sd",6))*sd) if np.isfinite(sd) and sd>0 else False
runs=(x.ne(x.shift())|d[dc].diff().dt.days.ne(1)).cumsum()
lengths=x.groupby(runs).transform("size")
d["flag_flatline_positive"]=x.gt(0)&lengths.ge(int(p.get("flatline_days",14)))
d["flag_flatline_zero"]=x.eq(0)&lengths.ge(int(p.get("flatline_days",14)))
counts={c:int(d[c].sum()) for c in d if c.startswith("flag_")}
path=out("swe_flagged.csv"); d.to_csv(path,index=False)
with open(out("flag_summary.json"),"w") as f: json.dump({"counts":counts,"policy":"Flags retained for review. Zero-SWE plateaus are normal snow-free conditions; positive plateaus and spikes are screening flags, not automatic deletions. No interpolation.","units":"mm"},f,indent=2)
if counts["flag_negative"]: fail("Negative SWE values found; see swe_flagged.csv. Review before metrics.")
complete({"output_file":str(path),"value_col":vc,"flag_counts":counts,"observations_removed":0})