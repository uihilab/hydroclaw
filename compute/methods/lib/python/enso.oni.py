# Oceanic Nino Index as NOAA CPC computes it: monthly Nino-3.4 SST (5S-5N, 170W-120W, area mean
# weighted by cos(latitude)), anomalies from 30-year base periods that slide in 5-year steps
# (1936-1965 for 1950-1955, 1941-1970 for 1956-1960, ..., the latest complete one for recent
# years), then a centred 3-month running mean. Seasons are labelled DJF ... NDJ with the year of
# the middle month. base = "fixed" uses base_start-base_end for every year instead.
# Input: path, a monthly SST grid (NetCDF/Zarr) or a CSV that already holds the Nino-3.4 mean.
import numpy as np
import pandas as pd

p = inputs()
src = p.get('path') or p.get('file')
if not src:
    fail("input 'path' (monthly SST grid, or a CSV of the Nino-3.4 area mean) is missing")
if str(src).lower().endswith(('.csv', '.txt')):
    d = pd.read_csv(src)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'time')), None)
    if dc is not None:
        t = pd.to_datetime(d[dc])
    elif {'year', 'month'} <= set(d.columns):
        t = pd.to_datetime(dict(year=d.year, month=d.month, day=1))
    else:
        fail('the CSV needs a date column or year and month columns')
    col = p.get('column') or next((c for c in d.columns if str(c).startswith(('nino34', 'sea_surface_temperature', 'sst'))), None)
    if col is None:
        fail(f"no Nino-3.4 SST column (nino34*, sea_surface_temperature*, sst*) among {', '.join(map(str, d.columns))}")
    sst = pd.Series(pd.to_numeric(d[col], errors='coerce').to_numpy(), index=pd.PeriodIndex(t, freq='M'))
    region = f'area mean given in column {col}'
else:
    import xarray as xr
    ds = xr.open_zarr(src) if str(src).endswith('.zarr') else xr.open_dataset(src)
    var = p.get('variable') or next((v for v in ds.data_vars if v.lower() in ('sst', 'tos', 'sea_surface_temperature', 'analysed_sst')), None)
    if var is None:
        fail(f'no SST variable among {list(ds.data_vars)}; give variable')
    da = ds[var]
    la = next(c for c in da.dims if 'lat' in c.lower())
    lo = next(c for c in da.dims if 'lon' in c.lower())
    lon = da[lo] % 360
    da = da.assign_coords({lo: lon}).sortby(lo).sortby(la)
    box = da.sel({la: slice(-5, 5), lo: slice(190, 240)})
    if box.sizes[la] == 0 or box.sizes[lo] == 0:
        fail('the grid does not cover the Nino-3.4 box (5S-5N, 170W-120W)')
    m = box.weighted(np.cos(np.deg2rad(box[la]))).mean((la, lo))
    if str(da.attrs.get('units', '')).lower() in ('k', 'kelvin'):
        m = m - 273.15
    s = m.to_series()
    s.index = pd.to_datetime([str(x)[:10] for x in s.index])
    sst = s.resample('MS').mean()
    sst.index = sst.index.to_period('M')
    region = 'Nino-3.4 box 5S-5N, 170W-120W, cos(latitude) weights'

sst = sst[~sst.index.duplicated()].sort_index()
counts = sst.groupby(sst.index.year).count()
last_full = int(counts[counts == 12].index.max())
first_year = int(sst.index.year.min())
mode = p.get('base', 'sliding_30y')
win = int(p.get('smoothing_months', 3))


def base_of(y):
    if mode == 'fixed':
        return int(p.get('base_start', 1991)), int(p.get('base_end', 2020))
    b = 1936 if y <= 1955 else 1941 + 5 * ((y - 1956) // 5)
    while b + 29 > last_full:
        b -= 5
    return b, b + 29


clim, partial = {}, set()
anom = pd.Series(np.nan, index=sst.index)
for per, v in sst.items():
    b0, b1 = base_of(per.year)
    key = (b0, per.month)
    if key not in clim:
        sel = sst[(sst.index.year >= b0) & (sst.index.year <= b1) & (sst.index.month == per.month)]
        clim[key] = (sel.mean(), sel.count())
    c, n = clim[key]
    if n < 30:
        partial.add(per.year)
    anom[per] = v - c
oni = anom.rolling(win, center=True, min_periods=win).mean()
SEAS = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ']
res = pd.DataFrame({'year': sst.index.year, 'month': sst.index.month,
                    'season': [SEAS[(m - 1) % 12] if win == 3 else '' for m in sst.index.month],
                    'nino34_sst_c': sst.values, 'anomaly_c': anom.values, 'oni_c': oni.values,
                    'base_start': [base_of(y)[0] for y in sst.index.year], 'base_end': [base_of(y)[1] for y in sst.index.year]})
res = res.dropna(subset=['oni_c'])
path = out('oni.csv')
res.to_csv(path, index=False)
complete({'output_file': str(path), 'seasons': int(len(res)), 'first': f"{res.year.iloc[0]} {res.season.iloc[0]}",
          'last': f"{res.year.iloc[-1]} {res.season.iloc[-1]}", 'region': region, 'base': mode,
          'latest_base': list(base_of(9999)), 'smoothing_months': win,
          'years_with_incomplete_base': sorted(partial),
          'note': 'years listed in years_with_incomplete_base have a base period that starts before the record; their anomalies differ from CPC'})
