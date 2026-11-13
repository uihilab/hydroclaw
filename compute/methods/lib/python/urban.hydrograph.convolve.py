# HydroClaw library script: urban.conv.discrete (capability urban.hydrograph.convolution).
# Direct-runoff hydrograph Q(t_n) = sum_m P_m U(t_n - t_m + dt): excess depths P_m (mm per step, each
# labelled at the end of its interval) convolved with unit-hydrograph ordinates U (m3/s per mm, U(0) at
# t = 0) at the same time step, as in NEH 630 chapter 16 example 16-1 (table 16-4).
import numpy as np
import pandas as pd

p = inputs()
ex = pd.read_csv(p['file'])
dc = next((c for c in ex.columns if c.lower() in ('date', 'datetime', 'time')), None)
rc = [c for c in ex.columns if c == 'runoff' or c.startswith('runoff_')]
if dc is None or not rc:
    fail("the excess-rainfall series needs date and runoff columns")
t = pd.to_datetime(ex[dc])
P = pd.to_numeric(ex[rc[0]], errors='coerce').to_numpy()
if np.isnan(P).any():
    fail('the excess-rainfall series has gaps; the convolution needs every step')
uh = pd.read_csv(p['uh'], dtype={'site': str})
if 'site' in uh.columns and uh['site'].nunique() > 1:
    pick = p.get('site_id')
    if pick is None:
        fail('the unit-hydrograph table holds several sites; give site_id')
    uh = uh[uh['site'] == str(pick)]
U = uh['unit_hydrograph_ordinate'].to_numpy(dtype=float)
dt_s = float(np.median(np.diff(t.values).astype('timedelta64[s]').astype(float)))
dt_uh = float(np.median(np.diff(uh['time_h'].to_numpy(dtype=float)))) * 3600
if abs(dt_uh - dt_s) > 0.01 * dt_s:
    fail(f'time steps differ: excess {dt_s / 60:g} min, unit hydrograph {dt_uh / 60:g} min; build the unit hydrograph at the storm step')
c = np.convolve(P, U)
times = t.iloc[0] + pd.to_timedelta((np.arange(len(c)) - 1) * dt_s, unit='s')
res = pd.DataFrame({'date': times.strftime('%Y-%m-%d %H:%M:%S'), 'discharge': c})
path = out('direct_runoff_hydrograph.csv')
res.to_csv(path, index=False)
k = int(np.argmax(c))
complete({'output_file': path, 'rows': len(res), 'peak_m3s': float(c[k]), 'time_of_peak': res['date'].iloc[k],
          'excess_mm': float(P.sum()), 'volume_m3': float(c.sum() * dt_s), 'time_step_min': dt_s / 60})
