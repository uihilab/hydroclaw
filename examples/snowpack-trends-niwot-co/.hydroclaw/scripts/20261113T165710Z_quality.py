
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

start=pd.Timestamp(p["start"]); end=pd.Timestamp(p["end"])
if dates.duplicated().any(): fail("Duplicate daily dates require review")
series=pd.Series(values.to_numpy(),index=dates).sort_index().reindex(pd.date_range(start,end,freq="D"))
missing=series.isna()
groups=(missing!=missing.shift()).cumsum()
longest=int(missing.groupby(groups).sum().max())
wy=series.index.year+(series.index.month>=10)
annual=series.groupby(wy).agg(["size","count"])
annual["coverage"]=annual["count"]/annual["size"]
annual.index.name="water_year"
af=out("water_year_coverage.csv"); annual.to_csv(af)
summary={"start":str(start.date()),"end":str(end.date()),"expected_days":len(series),"observed_days":int(series.notna().sum()),"missing_days":int(missing.sum()),"missing_fraction":float(missing.mean()),"longest_gap_days":longest,"complete_water_years":int((annual.coverage==1).sum())}
f=out("completeness.csv"); pd.DataFrame([summary]).to_csv(f,index=False)
complete({"output_file":f,"file":f,"annual_file":af,**summary})
