from pathlib import Path
import pandas as pd
from neuralhydrology.datasetzoo.camelsus import load_camels_us_attributes
p=inputs()
def as_list(v):
    if v is None or v=='': return []
    return [str(x).strip() for x in (v if isinstance(v,(list,tuple)) else str(v).split(',')) if str(x).strip()]
data_dir=p.get('data_dir')
if not data_dir or not (Path(data_dir)/'camels_attributes_v2.0').is_dir():
    fail('neuralhydrology reads a local CAMELS-US directory: pass data_dir containing camels_attributes_v2.0/ (download CAMELS-US from https://gdex.ucar.edu/dataset/camels.html)')
sites=[s.upper().replace('USGS-','').zfill(8) for s in as_list(p.get('sites') or p.get('site') or p.get('gauge_id'))]
df=load_camels_us_attributes(Path(data_dir),sites)
if df is None or df.empty: fail(f'No CAMELS attributes for {sites or "any basin"} in {data_dir}')
want=as_list(p.get('attributes'))
if want:
    bad=[a for a in want if a not in df.columns]
    if bad: fail(f'Unknown CAMELS attributes {bad}')
    df=df[want]
df.index.name='gauge_id'
path=out('camels_attributes.csv'); df.reset_index().to_csv(path,index=False)
complete({'output_file':str(path),'rows':len(df),'attributes':len(df.columns),'sites':df.index.tolist()[:50],'data_dir':str(data_dir),
          'source':'CAMELS-US attributes v2.0 (Addor et al. 2017) read by neuralhydrology.datasetzoo.camelsus.load_camels_us_attributes'})
