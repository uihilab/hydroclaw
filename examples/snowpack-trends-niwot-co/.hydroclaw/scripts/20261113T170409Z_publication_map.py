
import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
apply_publication_style()
p=inputs()

import cartopy.crs as ccrs
import cartopy.feature as cfeature
from hydro_style import map_gridlines
lon=float(p["lon"]); lat=float(p["lat"])
proj=ccrs.PlateCarree()
fig=plt.figure(figsize=(7.2,4.8))
ax=fig.add_axes([.19,.16,.47,.76],projection=proj)
ax.set_extent([lon-1.6,lon+1.6,lat-1.3,lat+1.3],crs=proj)
ax.add_feature(cfeature.LAND,facecolor="#f2f0eb")
ax.add_feature(cfeature.STATES,linewidth=.7,edgecolor="#666666")
ax.add_feature(cfeature.RIVERS,linewidth=.4,edgecolor="#88aacc")
ax.plot(lon,lat,"o",transform=proj,color=PALETTE["red_strong"],ms=6)
ax.annotate(p["name"],(lon,lat),xycoords=ax.transData,xytext=(8,8),textcoords="offset points",fontsize=8)
map_gridlines(ax,left=True,bottom=True)
locator=fig.add_axes([.76,.56,.22,.32],projection=proj)
locator.set_extent([-125,-66,24,50],crs=proj)
locator.add_feature(cfeature.LAND,facecolor="#f2f0eb")
locator.add_feature(cfeature.COASTLINE,linewidth=.4)
locator.add_feature(cfeature.STATES,linewidth=.25,edgecolor="#888888")
locator.plot(lon,lat,"o",transform=proj,color=PALETTE["red_strong"],ms=3)
map_gridlines(locator,left=False,bottom=False)
finalize_figure(fig,out("study_map.png"))
fig.savefig(out("study_map.pdf"),format="pdf",dpi=300,bbox_inches="tight")
complete({"figure":out("study_map.png"),"pdf":out("study_map.pdf")})
