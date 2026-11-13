
import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
apply_publication_style()
p=inputs()

df=pd.read_csv(p["file"])
dt=pd.to_datetime(df[p.get("date_col","date")])
v=pd.to_numeric(df[p["column"]],errors="coerce")
monthly=pd.DataFrame({"year":dt.dt.year+(dt.dt.month>=10),"month":dt.dt.month,"swe":v})
monthly["month_wy"]=(monthly.month-10)%12
means=monthly.groupby(["year","month_wy"]).swe.mean().unstack().reindex(columns=range(12))
means.to_csv(out("monthly_mean_swe_mm.csv"))
zz=np.asarray(show(means.to_numpy(),"depth"))
fig,(ax,cl)=plt.subplots(2,1,figsize=(7.2,6),gridspec_kw={"height_ratios":[2.5,1.2]},sharex=True)
mesh=ax.pcolormesh(np.arange(13)-.5,np.arange(len(means)+1)-.5,zz,cmap="Blues",shading="flat")
ticks=np.arange(0,len(means),5)
ax.set_yticks(ticks,means.index[ticks]); ax.set_ylabel("Water year")
cb=fig.colorbar(mesh,ax=ax,pad=.02); cb.set_label(label("Monthly mean SWE","depth"))
for row in zz: cl.plot(range(12),row,color=PALETTE["blue_main"],alpha=.14,lw=.6)
cl.plot(range(12),np.nanmedian(zz,axis=0),color=PALETTE["blue_main"],lw=2,label="Median of water years")
cl.set_ylabel(label("SWE","depth")); cl.set_xlabel("Month")
cl.set_xticks(range(12),["Oct","Nov","Dec","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep"])
cl.legend(frameon=False,fontsize=8); cl.margins(y=.1)
fig.tight_layout()
finalize_figure(fig,out("seasonal_swe.png"))
fig.savefig(out("seasonal_swe.pdf"),format="pdf",dpi=300,bbox_inches="tight")
complete({"figure":out("seasonal_swe.png"),"pdf":out("seasonal_swe.pdf"),"monthly_file":out("monthly_mean_swe_mm.csv")})
