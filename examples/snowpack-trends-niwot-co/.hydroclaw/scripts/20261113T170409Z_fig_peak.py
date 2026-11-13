
import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
apply_publication_style()
p=inputs()

df=pd.read_csv(p["file"])
dates=pd.to_datetime(df[p.get("date_col","date")])
y=pd.to_numeric(df[p["column"]],errors="coerce").to_numpy()
yy=show(y,"depth")
fig,ax=plt.subplots(figsize=(7.2,3.5))
if p.get("annual",False):
    ax.plot(dates.dt.year,yy,"o-",color=PALETTE["blue_main"],ms=3,lw=1)
    ax.set_xlabel("Water year")
else:
    ax.plot(dates,yy,color=PALETTE["blue_main"],lw=.65)
    ax.set_xlabel("Date")
ax.set_ylabel(label(p["quantity_label"],"depth")); ax.margins(x=.02,y=.08)
name=p["output_name"]; finalize_figure(fig,out(name+".png"))
fig.savefig(out(name+".pdf"),format="pdf",dpi=300,bbox_inches="tight")

if p.get("annual",False):
    extremes=[]
    for c in ["peak_swe_mm","peak_doy","melt_rate_mm_day"]:
        vals=pd.to_numeric(df[c],errors="coerce")
        units="days since water-year start" if c=="peak_doy" else ("in/day" if c=="melt_rate_mm_day" else "in")
        for kind,value in [("minimum",vals.min()),("maximum",vals.max())]:
            for idx in df.index[vals==value]:
                extremes.append({"variable":c,"extreme":kind,"water_year":int(dates.iloc[idx].year),"value":float(value if c=="peak_doy" else show(value,"depth")),"units":units})
    pd.DataFrame(extremes).to_csv(out("extreme_years.csv"),index=False)
complete({"figure":out(name+".png"),"pdf":out(name+".pdf")})
