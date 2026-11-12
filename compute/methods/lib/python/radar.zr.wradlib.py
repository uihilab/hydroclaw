# Reflectivity (dBZ) to rain rate (mm h-1) by a Z-R power law with wradlib: dBZ capped at max_dbz,
# values below min_dbz are zero rain, Z = idecibel(dBZ), R = (Z/a)^(1/b) (wradlib.zr.z_to_r).
# Relations: wsr88d_convective (300, 1.4; Fulton et al. 1998), marshall_palmer (200, 1.6),
# tropical (250, 1.2; Rosenfeld et al. 1993), or custom a, b. Input: a CF NetCDF grid with a
# radar_reflectivity variable (key 'file' or 'path'), or a CSV series with a radar_reflectivity column.
import numpy as np
import pandas as pd
import xarray as xr
import wradlib as wrl
p = inputs()
src = p.get('file') or p.get('path')
if not src: fail("input 'file' (reflectivity grid or series) is missing")
REL = {'wsr88d_convective': (300.0, 1.4), 'marshall_palmer': (200.0, 1.6), 'tropical': (250.0, 1.2)}
rel = str(p.get('relation') or 'wsr88d_convective')
if rel == 'custom' or (p.get('a') is not None and p.get('b') is not None):
    if p.get('a') is None or p.get('b') is None: fail('a custom relation needs both a and b')
    a, b = float(p['a']), float(p['b']); rel = 'custom' if rel not in REL or (a, b) != REL[rel] else rel
elif rel in REL: a, b = REL[rel]
else: fail(f'relation must be one of {sorted(REL)} or custom')
cap = float(p.get('max_dbz') if p.get('max_dbz') is not None else 53.0)
floor = float(p.get('min_dbz') if p.get('min_dbz') is not None else 5.0)
def convert(dbz):
    dbz = np.asarray(dbz, dtype='float64')
    capped = int(np.sum(dbz > cap))
    d = np.minimum(dbz, cap)
    r = wrl.zr.z_to_r(wrl.trafo.idecibel(d), a=a, b=b)
    r = np.where(d < floor, 0.0, r)
    r = np.where(np.isnan(dbz), np.nan, r)
    return r, capped
if str(src).lower().endswith(('.nc', '.nc4', '.netcdf')):
    ds = xr.open_dataset(src)
    name = next((v for v in ds.data_vars if v.startswith('radar_reflectivity')), None)
    if name is None: fail(f'{src} has no radar_reflectivity variable (variables: {list(ds.data_vars)})')
    r, capped = convert(ds[name].values)
    res = ds.drop_vars(name).assign(precipitation_rate=(ds[name].dims, r.astype('float32')))
    res['precipitation_rate'].attrs.update(units='mm h-1', long_name=f'rain rate from Z = {a:g} R^{b:g}', zr_a=a, zr_b=b, max_dbz=cap, min_dbz=floor)
    res.attrs.update(ds.attrs); res.attrs['history'] = f'radar.zr: wradlib.zr.z_to_r with a={a}, b={b}'
    path = out('precipitation_rate.nc'); res.to_netcdf(path, encoding={'precipitation_rate': {'zlib': True, 'complevel': 4}})
    valid = r[np.isfinite(r)]
else:
    d = pd.read_csv(src)
    col = next((c for c in d.columns if c.startswith('radar_reflectivity')), None)
    if col is None: fail(f'{src} has no radar_reflectivity column (columns: {list(d.columns)})')
    r, capped = convert(pd.to_numeric(d[col], errors='coerce'))
    d['precipitation_rate'] = r
    path = out('precipitation_rate.csv'); d.to_csv(path, index=False)
    valid = r[np.isfinite(r)]
complete({'output_file': str(path), 'relation': rel, 'a': a, 'b': b, 'max_dbz': cap, 'min_dbz': floor, 'units': 'mm h-1',
          'cells': int(valid.size), 'cells_capped': capped, 'wet_fraction': float((valid > 0).mean()) if valid.size else None,
          'max_rate_mm_h': float(valid.max()) if valid.size else None, 'rate_at_cap_mm_h': float(wrl.zr.z_to_r(wrl.trafo.idecibel(cap), a=a, b=b)),
          'function': 'wradlib.zr.z_to_r'})
