# Rain-rate grids (mm h-1, CF NetCDF, time UTC) to accumulations (mm). Each frame represents the interval
# from the previous frame to its own time (capped at max_gap_minutes, default 3 x the median step), and
# its depth is wradlib.trafo.r_to_depth(rate, seconds). Fixed windows (t - duration, t] end on multiples of
# the duration; sliding windows end at every frame time. Windows whose valid frames cover less than
# min_coverage of the duration are dropped (set missing). Params: duration, window, min_coverage.
import re
import numpy as np
import pandas as pd
import xarray as xr
import wradlib as wrl
p = inputs()
src = p.get('path') or p.get('file')
if not src: fail("input 'path' (rain-rate grids) is missing")
ds = xr.open_dataset(src)
if 'precipitation_rate' not in ds: fail(f'{src} has no precipitation_rate variable (variables: {list(ds.data_vars)})')
da = ds['precipitation_rate'].transpose('time', ...)
t = pd.DatetimeIndex(da['time'].values)
if len(t) < 2: fail('at least 2 rate frames are needed')
m = re.match(r'^\s*([0-9.]+)\s*(min|h|d)\s*$', str(p.get('duration') or '1h'))
if not m: fail('duration must look like 30min, 1h, 3h or 1d')
dur = pd.Timedelta(float(m.group(1)), unit={'min': 'min', 'h': 'h', 'd': 'D'}[m.group(2)])
window = str(p.get('window') or 'fixed'); cov = float(p.get('min_coverage') if p.get('min_coverage') is not None else 0.9)
dt = np.diff(t.values).astype('timedelta64[s]').astype(float)
med = float(np.median(dt)); cap = float(p.get('max_gap_minutes') or 3 * med / 60) * 60
secs = np.concatenate([[med], np.minimum(dt, cap)])          # interval each frame stands for, ending at its time
gap_dropped = float(np.sum(np.maximum(dt - cap, 0)) / 60)
depth = np.stack([wrl.trafo.r_to_depth(da.values[i].astype(float), secs[i]) for i in range(len(t))])
valid = np.isfinite(depth)
first = t[0] - pd.Timedelta(seconds=secs[0]) + dur          # earliest window the frames can fill
ends = pd.date_range(first.ceil(dur), t[-1].floor(dur), freq=dur) if window == 'fixed' else t[t >= first]
if not len(ends): fail(f'no {window} {dur} window fits between {t[0]} and {t[-1]}')
sums = []; kept = []; dropped = 0
for e in ends:
    sel = (t > e - dur) & (t <= e)
    covered = float(np.sum(secs[sel])) / dur.total_seconds()
    if covered < cov - 1e-9: dropped += 1; sums.append(np.full(da.shape[1:], np.nan)); kept.append(e); continue
    s = np.nansum(depth[sel], axis=0); s[~valid[sel].any(axis=0)] = np.nan
    sums.append(s); kept.append(e)
arr = np.stack(sums).astype('float32')
out_ds = xr.Dataset({'precipitation': (da.dims, arr)}, coords={**{c: ds[c] for c in da.dims[1:]}, 'time': pd.DatetimeIndex(kept).values})
for c in ('lat', 'lon'):
    if c in ds.coords and c not in out_ds.coords: out_ds = out_ds.assign_coords({c: ds[c]})
out_ds['precipitation'].attrs.update(units='mm', long_name=f'{window} {dur} accumulation of rain rate', cell_methods='time: sum')
out_ds['time'].attrs['long_name'] = 'end of the accumulation window (UTC)'
path = out('precipitation_accumulated.nc'); out_ds.to_netcdf(path, encoding={'precipitation': {'zlib': True, 'complevel': 4}})
complete({'output_file': str(path), 'duration': str(p.get('duration') or '1h'), 'window': window, 'windows': len(kept), 'windows_dropped_for_coverage': dropped,
          'frames': len(t), 'median_step_minutes': med / 60, 'minutes_not_represented_by_gaps': gap_dropped,
          'max_accumulation_mm': float(np.nanmax(arr)) if np.isfinite(arr).any() else None, 'function': 'wradlib.trafo.r_to_depth'})
