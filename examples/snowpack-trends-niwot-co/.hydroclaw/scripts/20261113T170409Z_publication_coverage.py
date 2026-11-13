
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
wy=dt.dt.year+(dt.dt.month>=10)
fraction=v.notna().groupby(wy).mean()
fig,ax=plt.subplots(figsize=(7.2,3.2))
ax.bar(fraction.index,fraction*100,color=PALETTE["blue_main"],width=.82)
ax.set_xlabel("Water year"); ax.set_ylabel("Daily SWE coverage (%)")
ax.margins(x=.02,y=.08)
finalize_figure(fig,out("data_coverage.png"))
fig.savefig(out("data_coverage.pdf"),format="pdf",dpi=300,bbox_inches="tight")
complete({"figure":out("data_coverage.png"),"pdf":out("data_coverage.pdf")})
