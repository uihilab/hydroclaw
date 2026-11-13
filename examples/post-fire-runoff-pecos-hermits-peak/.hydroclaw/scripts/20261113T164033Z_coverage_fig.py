import json
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from hydro_style import apply_publication_style,finalize_figure,PALETTE
p=inputs()
start,end=pd.Timestamp(p["start"]),pd.Timestamp(p["end"])
calendar=pd.date_range(start,end)
rows=[]
apply_publication_style(font_size=11,axes_linewidth=1.1)
fig,ax=plt.subplots(figsize=(11,3.4))
for i,(port,name,cols) in enumerate([("discharge","USGS daily discharge",["flow_cfs","discharge_cfs","discharge"]),("precipitation","Open-Meteo daily precipitation",["precip_mm","precipitation_sum","precipitation_mm","precipitation"])]):
    df=pd.read_csv(p[port],parse_dates=["date"])
    col=next((c for c in cols if c in df),None)
    if not col or df.empty: fail("Missing daily data for "+name)
    v=df.drop_duplicates("date").set_index("date")[col].reindex(calendar)
    valid=v.notna().to_numpy()
    changes=np.diff(np.r_[False,valid,False].astype(int))
    for a,b in zip(np.where(changes==1)[0],np.where(changes==-1)[0]):
        ax.barh(i,mdates.date2num(calendar[b-1]+pd.Timedelta(days=1))-mdates.date2num(calendar[a]),left=mdates.date2num(calendar[a]),height=.35,color=PALETTE["blue_main"],edgecolor="none")
    missing=~valid
    edges=np.diff(np.r_[False,missing,False].astype(int))
    lengths=np.where(edges==-1)[0]-np.where(edges==1)[0]
    rows.append({"dataset":name,"input_file":str(p[port]),"first":str(df.date.min().date()),"last":str(df.date.max().date()),"expected_days":len(calendar),"valid_days":int(valid.sum()),"missing_days":int(missing.sum()),"completeness_pct":100*float(valid.mean()),"longest_gap_days":int(lengths.max()) if len(lengths) else 0})
ax.set_yticks([0,1],["USGS daily discharge","Open-Meteo daily precipitation"])
ax.set_ylabel("Dataset")
ax.set_xlabel("Date")
ax.set_ylim(-.6,1.6)
ax.invert_yaxis()
loc=mdates.AutoDateLocator(minticks=6,maxticks=10)
ax.xaxis.set_major_locator(loc);ax.xaxis.set_major_formatter(mdates.ConciseDateFormatter(loc));ax.xaxis_date()
ax.grid(axis="x",alpha=.2)
ax.text(.01,.98,str(p["place_label"]),transform=ax.transAxes,ha="left",va="top",fontweight="bold")
paths=finalize_figure(fig,out("data_coverage.png"),formats=["png","pdf"],dpi=300,pad=1.6)
pd.DataFrame(rows).to_csv(out("datasets.csv"),index=False)
with open(out("README.md"),"w") as f:
    f.write("# Daily data coverage\n\nBlue spans mark days with valid input values across the study period. Gaps remain blank. Coverage is evaluated directly from the current plan inputs, using the screened discharge series and point precipitation archive; it does not imply that reanalysis precipitation is a basin observation. See datasets.csv for expected days, completeness and longest gaps. Both PNG and vector PDF are provided.\n")
complete({"output_file":str(out("data_coverage.png")),"outputs":[str(x) for x in paths],"dataset_count":len(rows),"missing_days":sum(r["missing_days"] for r in rows)})
