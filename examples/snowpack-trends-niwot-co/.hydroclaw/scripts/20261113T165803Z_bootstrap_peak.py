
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

from scipy.stats import theilslopes
from arch.bootstrap import MovingBlockBootstrap
valid=values.notna()
d=dates[valid]; y=values[valid].to_numpy(float)
order=np.argsort(d.to_numpy()); d=d.iloc[order]; y=y[order]
years=d.dt.year.to_numpy()
if len(y)<10: fail("Fewer than ten complete annual values")
if not np.all(np.diff(years)==1): fail("Internal annual gaps; bootstrap cannot compress time")
x=years-years[0]
slope,intercept,_,_=theilslopes(y,x,method="separate")
resid=y-(intercept+slope*x); resid=resid-resid.mean()
rows=[]; ensembles=[]
for block in p.get("block_lengths",[2,3,5]):
    bs=MovingBlockBootstrap(int(block),resid,seed=int(p.get("seed",663)))
    slopes=[]
    for pos,kw in bs.bootstrap(int(p.get("n_boot",5000))):
        yy=intercept+slope*x+pos[0]
        slopes.append(float(theilslopes(yy,x,method="separate")[0]))
    lo,hi=np.quantile(slopes,[0.025,0.975])
    factor=10.0 if vc=="peak_doy" else 10.0/25.4
    unit="days/decade" if vc=="peak_doy" else ("in/day/decade" if vc=="melt_rate_mm_day" else "in/decade")
    rows.append({"variable":vc,"block_length":block,"n":len(y),"slope_per_year_si":float(slope),"ci_low_per_year_si":float(lo),"ci_high_per_year_si":float(hi),"slope_per_decade":float(slope*factor),"ci_low_per_decade":float(lo*factor),"ci_high_per_decade":float(hi*factor),"units":unit})
    ensembles.extend({"block_length":block,"slope_per_year_si":s} for s in slopes)
f=out("slope_intervals.csv"); pd.DataFrame(rows).to_csv(f,index=False)
rf=out("slope_replicates.csv"); pd.DataFrame(ensembles).to_csv(rf,index=False)
extremes={"minimum":float(y.min()),"minimum_years":years[y==y.min()].tolist(),"maximum":float(y.max()),"maximum_years":years[y==y.max()].tolist()}
complete({"output_file":f,"file":f,"replicates":rf,"primary":next(r for r in rows if r["block_length"]==3),"sensitivity":rows,"extreme_years":extremes,"method":"Centered Theil-Sen residuals; overlapping moving-block resampling; actual annual dates; percentile 95% CI"})
