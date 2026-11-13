
import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
apply_publication_style()
p=inputs()

import json
df=pd.read_csv(p["file"])
c=p["column"]
dates=pd.to_datetime(df[p.get("date_col","date")])
y=pd.to_numeric(df[c],errors="coerce").to_numpy()
valid=np.isfinite(y); y=y[valid]; years=dates.dt.year.to_numpy()[valid]
with open(p["trend_file"]) as h: trend=json.load(h)
ci=pd.read_csv(p["interval_file"]); ci=ci.loc[ci.block_length==3].iloc[0]
if c=="peak_doy":
    yy=y; ylabel="Peak timing (water-year day)"; factor=1
elif c=="melt_rate_mm_day":
    yy=show(y,"depth"); ylabel=label("Mean melt rate","depth").replace(")","/day)"); factor=float(show(1.0,"depth"))
else:
    yy=show(y,"depth"); ylabel=label("Peak SWE","depth"); factor=float(show(1.0,"depth"))
slope=float(ci.slope_per_year_si)
intercept=float(np.median(y)-slope*np.median(years-years[0]))
fitted=(intercept+slope*(years-years[0]))*factor
fig,ax=plt.subplots(figsize=(7.2,4.5))
ax.plot(years,yy,"o-",color=PALETTE["blue_main"],lw=1.0,ms=4,label="Annual value")
ax.plot(years,fitted,color=PALETTE["red_strong"],lw=1.8,label="Sen trend")
ax.set_xlabel("Water year"); ax.set_ylabel(ylabel); ax.margins(x=.03,y=.12)
ax.legend(loc="lower center",bbox_to_anchor=(.5,1.01),ncol=2,frameon=False,fontsize=9)
pv=trend["modified_mann_kendall"]["p_value"]
text=f"Sen slope: {ci.slope_per_decade:.3g} {ci.units}; 95% CI [{ci.ci_low_per_decade:.3g}, {ci.ci_high_per_decade:.3g}]\nHamed–Rao Mann–Kendall p = {pv:.3g}\n95% CI: residual bootstrap with 3-year moving blocks"
fig.text(.16,.025,text,fontsize=7,ha="left",va="bottom")
fig.subplots_adjust(bottom=.30,left=.16,right=.98,top=.87)
name=p["output_name"]
finalize_figure(fig,out(name+".png"))
fig.savefig(out(name+".pdf"),format="pdf",dpi=300,bbox_inches="tight")
complete({"figure":out(name+".png"),"pdf":out(name+".pdf"),"slope_per_decade":float(ci.slope_per_decade),"ci_low":float(ci.ci_low_per_decade),"ci_high":float(ci.ci_high_per_decade),"units":ci.units,"p_hamed_rao":pv})
