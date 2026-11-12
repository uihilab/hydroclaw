# Radar rainfall nowcast with pysteps from equally spaced rain-rate grids (CF NetCDF, mm h-1, time UTC).
#   extrapolation: rain rate transformed to dB (pysteps.utils.transformation.dB_transform); motion from the
#                  last n_frames by dense Lucas-Kanade optical flow (or DARTS, Proesmans, VET); the latest
#                  observed field advected by backward semi-Lagrangian extrapolation (Lagrangian persistence).
#   sprog:         S-PROG (Seed 2003): cascade decomposition with AR(2) per level, smoothing small scales.
#   steps:         STEPS ensemble (Bowler et al. 2006): S-PROG plus stochastic noise and motion perturbations.
# Lead-time step equals the input step. Missing input cells are dry for S-PROG and STEPS (which need finite
# input) and are counted in the result; extrapolation keeps them missing.
import numpy as np
import pandas as pd
import xarray as xr
from pysteps import motion, nowcasts
from pysteps.utils import transformation
p = inputs()
mode = str(__MODE__ or 'extrapolation')
src = p.get('path') or p.get('file')
if not src: fail("input 'path' (rain-rate grids) is missing")
ds = xr.open_dataset(src)
var = 'precipitation_rate' if 'precipitation_rate' in ds else None
if var is None: fail(f'{src} has no precipitation_rate variable (variables: {list(ds.data_vars)})')
da = ds[var].transpose('time', ...)
t = pd.DatetimeIndex(da['time'].values)
if len(t) < 3: fail('at least 3 frames are needed')
dt = np.diff(t.values).astype('timedelta64[s]').astype(float) / 60
if np.ptp(dt) > 0.5: fail(f'frames are not equally spaced (steps {sorted(set(np.round(dt, 1)))} min); resample or fetch with step_minutes')
step = float(np.median(dt))
nf = int(p.get('n_frames') or 3)
nl = int(p.get('n_leadtimes') or 12)
thr = float(p.get('threshold') if p.get('threshold') is not None else 0.1)
R = da.values.astype('float64')[-max(nf, 3):]
missing = int(np.isnan(R).sum())
meta = {'unit': 'mm/h', 'transform': None, 'threshold': thr, 'zerovalue': 0.0, 'accutime': step}
Rdb, mdb = transformation.dB_transform(R, meta.copy(), threshold=thr, zerovalue=-15.0)
if mode == 'extrapolation':
    oflow = motion.get_method(str(p.get('motion') or 'lucaskanade'))
    if str(p.get('motion') or 'lucaskanade') == 'lucaskanade':
        try:
            import cv2  # noqa: F401  (dense Lucas-Kanade needs OpenCV)
        except ImportError:
            fail('Lucas-Kanade optical flow needs OpenCV: pip install opencv-python-headless (or use motion darts, proesmans or vet)')
    V = oflow(Rdb[-nf:])
    fc = nowcasts.get_method('extrapolation')(R[-1], V, nl)
    dims = ('time',) + da.dims[1:]; arr = fc
    role = 'prediction'
else:
    lat = ds['lat'].values
    if lat.ndim == 1 and 'lon' in ds and ds['lon'].ndim == 1:
        dy = abs(float(np.median(np.diff(lat)))) * 111.2; dx = abs(float(np.median(np.diff(ds['lon'].values)))) * 111.2 * np.cos(np.radians(float(np.mean(lat))))
        km = (dx + dy) / 2
    else:
        km = abs(float(np.median(np.diff(ds['x'].values)))) / 1000.0
    Rf = np.where(np.isfinite(Rdb), Rdb, -15.0)
    V = motion.get_method('lucaskanade')(Rf[-nf:])
    nc = int(p.get('n_cascade_levels') or 6)
    if mode == 'sprog':
        fc = nowcasts.get_method('sprog')(Rf[-3:], V, nl, n_cascade_levels=nc, precip_thr=mdb['threshold'])
        dims = ('time',) + da.dims[1:]; role = 'prediction'
    else:
        ne = int(p.get('n_ens_members') or 20)
        fc = nowcasts.get_method('steps')(Rf[-3:], V, nl, n_ens_members=ne, n_cascade_levels=nc, precip_thr=mdb['threshold'],
                                           kmperpixel=km, timestep=step, noise_method='nonparametric', vel_pert_method='bps',
                                           mask_method='incremental', seed=int(p.get('seed') if p.get('seed') is not None else 24))
        dims = ('member', 'time') + da.dims[1:]; role = 'ensemble'
    arr, _ = transformation.dB_transform(fc, mdb, threshold=mdb['threshold'], inverse=True)
lead = pd.DatetimeIndex([t[-1] + pd.Timedelta(minutes=step * (k + 1)) for k in range(nl)])
coords = {c: ds[c] for c in da.dims[1:]}
coords['time'] = lead.values
for c in ('lat', 'lon'):
    if c in ds.coords and c not in coords: coords[c] = ds[c]
out_ds = xr.Dataset({var: (dims, np.asarray(arr, dtype='float32'))}, coords=coords)
out_ds[var].attrs.update(units='mm h-1', role=role, method=mode, motion=str(p.get('motion') or 'lucaskanade'), issued=str(t[-1]) + 'Z', step_minutes=step)
out_ds.attrs.update(source=f'pysteps {mode} nowcast from {src}', Conventions='CF-1.8')
path = out(f'nowcast_{mode}.nc'); out_ds.to_netcdf(path, encoding={var: {'zlib': True, 'complevel': 4}})
vals = np.asarray(arr, dtype=float)
complete({'output_file': str(path), 'method': mode, 'issued': str(t[-1]) + 'Z', 'step_minutes': step, 'lead_times': nl,
          'members': int(vals.shape[0]) if role == 'ensemble' else None, 'frames_used': int(min(len(t), max(nf, 3))),
          'input_missing_cells': missing, 'mean_motion_px_per_step': float(np.nanmean(np.hypot(V[0], V[1]))),
          'wet_fraction_last_lead': float(np.nanmean(vals[..., -1, :, :] >= thr)) if vals.ndim >= 3 else None,
          'max_rate_mm_h': float(np.nanmax(vals))})
