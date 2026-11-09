from pathlib import Path
import pandas as pd
from neuralhydrology.datasetzoo.camelsus import load_camels_us_forcings
p=inputs()
data_dir=p.get('data_dir')
product=str(p.get('product') or 'daymet').lower()
if not data_dir or not (Path(data_dir)/'basin_mean_forcing'/product).is_dir():
    fail(f'neuralhydrology reads a local CAMELS-US directory: pass data_dir containing basin_mean_forcing/{product}/ (download CAMELS-US from https://gdex.ucar.edu/dataset/camels.html)')
gauge=str(p.get('gauge_id') or p.get('site') or '').upper().replace('USGS-','').zfill(8)
if gauge=='00000000': fail('gauge_id (8-digit USGS id of a CAMELS basin) is required')
df,area=load_camels_us_forcings(Path(data_dir),gauge,product)
df.columns=[c.strip() for c in df.columns]
start=pd.Timestamp(p['start']) if p.get('start') else df.index.min(); end=pd.Timestamp(p['end']) if p.get('end') else df.index.max()
df=df.loc[(df.index>=start)&(df.index<=end)]
if df.empty: fail(f'CAMELS {product} forcing for {gauge} has no days between {start.date()} and {end.date()}')
def col(k): return next((c for c in df.columns if c.lower().startswith(k)),None)
need={k:col(k) for k in ['dayl','prcp','srad','swe','tmax','tmin','vp']}
miss=[k for k,v in need.items() if v is None]
if miss: fail(f'Forcing file lacks columns {miss}: {list(df.columns)}')
dayl=df[need['dayl']]
res=pd.DataFrame({'date':df.index.strftime('%Y-%m-%d'),'gauge_id':gauge,
    'precipitation_mm':df[need['prcp']].to_numpy(),'tmax_c':df[need['tmax']].to_numpy(),'tmin_c':df[need['tmin']].to_numpy(),
    # srad is the mean over daylight (W m-2): times day length (s) gives J m-2 d-1
    'shortwave_radiation_mj_m2_d':(df[need['srad']]*dayl/1e6).to_numpy(),'vapour_pressure_kpa':(df[need['vp']]/1000).to_numpy(),
    'swe_mm':df[need['swe']].to_numpy(),'day_length_s':dayl.to_numpy()})
path=out(f'camels_{product}_forcing.csv'); res.to_csv(path,index=False)
complete({'output_file':str(path),'gauge_id':gauge,'product':product,'rows':len(res),'start':res.date.iloc[0],'end':res.date.iloc[-1],
          'requested_start':p.get('start'),'requested_end':p.get('end'),'area_m2':int(area),
          'units':{'precipitation_mm':'mm/day','tmax_c':'degC','tmin_c':'degC','shortwave_radiation_mj_m2_d':'MJ m-2 d-1','vapour_pressure_kpa':'kPa','swe_mm':'mm'},
          'source':f'CAMELS-US basin-mean {product} forcing (Newman et al. 2015) read by neuralhydrology.datasetzoo.camelsus.load_camels_us_forcings'})
