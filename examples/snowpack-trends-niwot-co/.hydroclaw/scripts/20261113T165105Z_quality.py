import json
import numpy as np
import pandas as pd
p=inputs()
d=pd.read_csv(p["file"])
dc=p.get("date_col","date")
if dc not in d: fail("Date column absent; columns: "+", ".join(d.columns))
wanted=p.get("value_col","swe")
candidates=[c for c in [wanted,"swe_mm","snow_water_equivalent","swe"] if c in d]
candidates=list(dict.fromkeys(candidates))
if wanted in d: vc=wanted
elif len(candidates)==1: vc=candidates[0]
else: fail("Cannot identify the SWE column unambiguously: "+", ".join(d.columns))
dates=pd.to_datetime(d[dc],errors="coerce")
if dates.isna().any(): fail("Invalid dates in daily input")
if dates.duplicated().any(): fail("Duplicate daily dates require review")
series=pd.Series(pd.to_numeric(d[vc],errors="coerce").to_numpy(),index=dates).sort_index()
start=pd.Timestamp(p["start"]); end=pd.Timestamp(p["end"])
idx=pd.date_range(start,end,freq="D")
series=series.reindex(idx)
if series.notna().sum()==0: fail("No valid daily SWE observations in the scoped period")
def longest(mask):
    a=pd.Series(np.asarray(mask,dtype=bool))
    return int(a.groupby(a.ne(a.shift()).cumsum()).sum().max()) if len(a) else 0
wy=idx.year+(idx.month>=int(p.get("year_start_month",10)))
rows=[]
for year in sorted(set(wy)):
    s=series[wy==year]
    missing=s.isna()
    rows.append({"water_year":int(year),"expected_days":len(s),"valid_days":int(s.notna().sum()),"missing_days":int(missing.sum()),"coverage":float(s.notna().mean()),"longest_gap_days":longest(missing),"negative_days":int((s<0).sum()),"coverage_eligible":bool(s.notna().mean()>=float(p.get("min_coverage",.95))),"fully_observed":bool(s.notna().all())})
table=pd.DataFrame(rows)
path=out("water_year_completeness.csv"); table.to_csv(path,index=False)
flags=[c for c in d if any(k in c.lower() for k in ("flag","quality","qc"))]
flag_summary={c:{str(k):int(v) for k,v in d[c].fillna("<missing>").value_counts().items()} for c in flags}
meta={"value_col":vc,"input_units":"mm (fetch.snotel contract)","expected_days":len(idx),"valid_days":int(series.notna().sum()),"missing_days":int(series.isna().sum()),"longest_gap_days":longest(series.isna()),"fully_observed_years":int(table.fully_observed.sum()),"coverage_eligible_years":int(table.coverage_eligible.sum()),"provider_quality_columns":flags,"provider_flags":flag_summary,"provider_flags_status":"retained; interpretation requires provider metadata" if flags else "not supplied by the fetched table; provider QC cannot be verified","no_imputation":True}
with open(out("quality_summary.json"),"w") as f: json.dump(meta,f,indent=2)
complete({"output_file":str(path),**meta})