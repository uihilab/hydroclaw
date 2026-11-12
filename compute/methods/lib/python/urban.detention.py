# HydroClaw library script: detention storage sizing (capability urban.detention.sizing).
# Mode tr55_storage: TR-55 (1986) chapter 6, figure 6-1 relation in its appendix F form,
#   Vs/Vr = C0 + C1 (qo/qi) + C2 (qo/qi)^2 + C3 (qo/qi)^3,
# with table F-2 coefficients (types I and IA: 0.660, -1.76, 1.96, -0.730; types II and III: 0.682, -1.43,
# 1.64, -0.804); Vs = Vr (Vs/Vr) (eq. 6-2). The peak inflow qi and runoff volume Vr come from the inflow
# hydrograph (peak, and volume by the rectangle rule over its time steps) or from the parameters.
import numpy as np
import pandas as pd

MODE = __MODE__
if MODE != 'tr55_storage':
    fail(f'unknown mode {MODE}')
p = inputs()
COEF = {'I': (0.660, -1.76, 1.96, -0.730), 'IA': (0.660, -1.76, 1.96, -0.730),
        'II': (0.682, -1.43, 1.64, -0.804), 'III': (0.682, -1.43, 1.64, -0.804)}
kind = str(p.get('distribution') or 'II').upper().replace('TYPE', '').strip()
if kind not in COEF:
    fail(f'distribution must be I, IA, II or III (TR-55 table F-2), got {kind}')
if p.get('allowable_release') is None:
    fail('give allowable_release, the peak outflow qo in m3 s-1')
qo = float(p['allowable_release'])
source = 'parameters'
if p.get('file'):
    d = pd.read_csv(p['file'])
    dc = next((c for c in d.columns if c.lower() in ('date', 'datetime', 'time')), None)
    qc = [c for c in d.columns if c == 'discharge' or c.startswith('discharge_')]
    if dc is None or not qc:
        fail("the inflow hydrograph needs date and discharge columns")
    t = pd.to_datetime(d[dc])
    q = pd.to_numeric(d[qc[0]], errors='coerce').to_numpy()
    dt = float(np.median(np.diff(t.values).astype('timedelta64[s]').astype(float)))
    qi = float(np.nanmax(q))
    vr = float(np.nansum(q) * dt)
    source = f'inflow hydrograph ({len(q)} steps of {dt:g} s)'
else:
    if p.get('peak_inflow') is None or p.get('runoff_volume_m3') is None:
        fail('give the inflow hydrograph (file) or peak_inflow (m3 s-1) and runoff_volume_m3')
    qi = float(p['peak_inflow'])
    vr = float(p['runoff_volume_m3'])
ratio = qo / qi
c0, c1, c2, c3 = COEF[kind]
vs_vr = c0 + c1 * ratio + c2 * ratio ** 2 + c3 * ratio ** 3
vs = vs_vr * vr
note = '' if 0.1 <= ratio <= 0.8 else 'qo/qi outside 0.1-0.8, the range of TR-55 figure 6-1; the estimate is extrapolated'
res = pd.DataFrame([{'site': str(p.get('site_id') or 'basin'), 'storage_volume': vs, 'storage_volume_acre_ft': vs / 1233.48183754752,
                     'qo_over_qi': ratio, 'vs_over_vr': vs_vr, 'peak_inflow': qi, 'allowable_release': qo, 'runoff_volume_m3': vr,
                     'distribution': kind, 'note': note}])
path = out('detention_storage_tr55.csv')
res.to_csv(path, index=False)
complete({'output_file': path, 'rows': 1, 'storage_volume_m3': vs, 'storage_volume_acre_ft': vs / 1233.48183754752,
          'qo_over_qi': ratio, 'vs_over_vr': vs_vr, 'source': source, 'note': note})
