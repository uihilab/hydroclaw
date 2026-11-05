import pandas as pd
import numpy as np
import re,io,hashlib
from urllib.request import urlopen
from urllib.parse import urljoin
p=inputs()
index='https://www.nhc.noaa.gov/data/'
html=urlopen(index,timeout=60).read().decode()
links=re.findall(r'href=["\']([^"\']*hurdat2-1851-[^"\']+\.txt)["\']',html,re.I)
if not links: fail('Atlantic HURDAT2 link missing from official NHC archive')
url=urljoin(index,links[0]);raw=urlopen(url,timeout=120).read();text=raw.decode()
rows=[];storm_id=name=None
for line in text.splitlines():
    fields=[v.strip() for v in line.split(',')]
    if re.fullmatch(r'AL\d{6}',fields[0]):
        storm_id,name=fields[0],fields[1];continue
    if not storm_id or len(fields)<8: continue
    stamp=pd.to_datetime(fields[0]+fields[1],format='%Y%m%d%H%M',errors='coerce')
    if pd.isna(stamp) or not (pd.Timestamp(p['start'])<=stamp<pd.Timestamp(p['end'])+pd.Timedelta(days=1)):continue
    lat=float(fields[4][:-1])*(-1 if fields[4][-1]=='S' else 1)
    lon=float(fields[5][:-1])*(-1 if fields[5][-1]=='W' else 1)
    rows.append([storm_id,name,stamp,lat,lon,float(fields[6]),float(fields[7])])
d=pd.DataFrame(rows,columns=['storm_id','name','time','lat','lon','max_wind_kt','min_pressure_mb'])
d.loc[d.max_wind_kt<0,'max_wind_kt']=np.nan;d.loc[d.min_pressure_mb<0,'min_pressure_mb']=np.nan
# pandas supplies a conventional CSV read/write round-trip for the parsed official format.
d=pd.read_csv(io.StringIO(d.to_csv(index=False)))
path=out('hurdat2.csv');d.to_csv(path,index=False)
complete({'output_file':str(path),'source':url,'sha256':hashlib.sha256(raw).hexdigest(),'track_points':len(d),'storms':int(d.storm_id.nunique())})