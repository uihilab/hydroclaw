import json
import numpy as np
import pandas as pd
import rasterio
from rasterio.warp import calculate_default_transform, reproject, Resampling
from rasterio.features import shapes
from pyproj import Geod
import matplotlib.pyplot as plt
import cartopy.crs as ccrs
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
p=inputs()
apply_publication_style()
threshold=float(p["threshold"])
layers=[]
metrics=[]
for key, name in [("low_file","n = 0.025"),("file","n = 0.035"),("high_file","n = 0.050")]:
    with rasterio.open(p[key]) as src:
        if src.crs is None: fail("Depth raster has no CRS.")
        x=src.read(1,masked=True).filled(np.nan).astype(float)
        valid=np.isfinite(x)
        if not valid.any(): fail("Depth raster has no valid cells.")
        if np.nanmin(x) < -1e-6: fail("Negative modelled flood depth.")
        wet=valid & (x>=threshold)
        if src.crs.is_geographic:
            geod=Geod(ellps="WGS84")
            row_areas=[]
            for row in range(src.height):
                x0,y0=src.transform*(0,row)
                x1,y1=src.transform*(1,row+1)
                area,_=geod.polygon_area_perimeter([x0,x1,x1,x0],[y0,y0,y1,y1])
                row_areas.append(abs(area))
            area_m2=float(np.sum(wet.sum(axis=1)*np.asarray(row_areas)))
        else:
            factor=src.crs.linear_units_factor[1]
            area_m2=float(wet.sum()*abs(src.transform.a*src.transform.e-src.transform.b*src.transform.d)*factor**2)
        metrics.append({"scenario":name,"threshold_m":threshold,"inundated_area_km2":area_m2/1e6,"maximum_depth_m":float(np.nanmax(x)),"wet_cell_depth_p95_m":float(np.quantile(x[wet],.95)) if wet.any() else None})
        trans,width,height=calculate_default_transform(src.crs,"EPSG:4326",src.width,src.height,*src.bounds)
        y=np.full((height,width),np.nan,dtype="float32")
        reproject(x,y,src_transform=src.transform,src_crs=src.crs,dst_transform=trans,dst_crs="EPSG:4326",src_nodata=np.nan,dst_nodata=np.nan,resampling=Resampling.nearest)
        extent=[trans.c,trans.c+trans.a*width,trans.f+trans.e*height,trans.f]
        layers.append((name,y,extent))
vmax=max(float(np.nanmax(y)) for _,y,_ in layers)
if vmax<=0: vmax=threshold
fig,axes=plt.subplots(1,3,figsize=(12,4.3),subplot_kw={"projection":ccrs.PlateCarree()},layout="constrained")
for ax,(name,y,extent) in zip(axes,layers):
    z=np.ma.masked_where(~np.isfinite(y)|(y<threshold),show(y,"water_depth"))
    im=ax.imshow(z,origin="upper",extent=extent,transform=ccrs.PlateCarree(),cmap="Blues",vmin=0,vmax=float(show(vmax,"water_depth")))
    ax.set_extent(extent,crs=ccrs.PlateCarree())
    ax.text(.03,.97,name,transform=ax.transAxes,va="top")
    gl=ax.gridlines(draw_labels=True,linewidth=.3,alpha=.4)
    gl.top_labels=False
    gl.right_labels=False
    ax.set_xlabel("Longitude (degrees east)")
    ax.set_ylabel("Latitude (degrees north)")
fig.colorbar(im,ax=axes,label=label("Maximum flood depth","water_depth"),shrink=.8)
finalize_figure(fig,out("maximum_depth_sensitivity"))
table=pd.DataFrame(metrics)
table["inundated_area_display"]=show(table.inundated_area_km2.to_numpy(),"area")
table["maximum_depth_display"]=show(table.maximum_depth_m.to_numpy(),"water_depth")
table.to_csv(out("extent_depth_sensitivity.csv"),index=False)
complete({"output_file":out("extent_depth_sensitivity.csv"),"file":out("extent_depth_sensitivity.csv"),"figure":out("maximum_depth_sensitivity.png"),"scenarios":metrics,"interpretation":"Roughness sensitivity envelope, not a statistical confidence interval. Wet extent uses the configured depth threshold."})
