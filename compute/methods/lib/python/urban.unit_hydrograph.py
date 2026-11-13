# HydroClaw library script: unit hydrographs (capability urban.unit_hydrograph.synthetic).
# Mode nrcs_duh: NRCS curvilinear dimensionless unit hydrograph (peak rate factor 484), NEH Part 630
# chapter 16 (2007), table 16-1 and appendix 16A: unit duration dD (default 0.133 Tc, eq. 16A-13),
# time to peak Tp = dD/2 + 0.6 Tc (eq. 16A-7), peak qp = 484 A Q / Tp in ft3/s for A in mi2, Q = 1 in
# (eq. 16A-6), i.e. qp = 0.2083 A / Tp m3/s per mm for A in km2; ordinates are q/qp of table 16-1
# interpolated linearly in t/Tp at the output time step.
# Unlike RHMS::transform, the time to peak uses the unit duration dD of one step, not the length of the
# whole rainfall record, and the ordinates are not rescaled after the fact; the volume check is reported.
import numpy as np
import pandas as pd

MODE = __MODE__
if MODE != 'nrcs_duh':
    fail(f'unknown mode {MODE}')
p = inputs()
# NEH 630 table 16-1, t/Tp : q/qp (peak rate factor 484)
DUH = {0.0: 0.000, 0.1: 0.030, 0.2: 0.100, 0.3: 0.190, 0.4: 0.310, 0.5: 0.470, 0.6: 0.660, 0.7: 0.820, 0.8: 0.930,
       0.9: 0.990, 1.0: 1.000, 1.1: 0.990, 1.2: 0.930, 1.3: 0.860, 1.4: 0.780, 1.5: 0.680, 1.6: 0.560, 1.7: 0.460,
       1.8: 0.390, 1.9: 0.330, 2.0: 0.280, 2.2: 0.207, 2.4: 0.147, 2.6: 0.107, 2.8: 0.077, 3.0: 0.055, 3.2: 0.040,
       3.4: 0.029, 3.6: 0.021, 3.8: 0.015, 4.0: 0.011, 4.5: 0.005, 5.0: 0.000}
x = np.array(sorted(DUH))
y = np.array([DUH[k] for k in x])
prf = float(p.get('peak_rate_factor') or 484)
if prf != 484:
    fail('only the standard NRCS dimensionless unit hydrograph (peak rate factor 484, NEH 630 table 16-1) is tabulated here')
K = 484 * 0.028316846592 / (2.589988110336 * 25.4)   # m3/s per mm, A in km2, Tp in h


def table(key, var):
    v = p.get(key)
    if not v:
        return None
    d = pd.read_csv(v, dtype={'site': str})
    if 'site' not in d.columns:
        d.insert(0, 'site', str(p.get('site_id') or 'basin'))
    d['site'] = d['site'].astype(str)
    c = [c for c in d.columns if c == var or c.startswith(var + '_')]
    if not c:
        fail(f"input '{key}' has no {var} column")
    return d.set_index('site')[c[0]].astype(float)


area = table('site', 'drainage_area')
tc = table('tc', 'time_of_concentration')
if area is None or tc is None:
    fail("nrcs_duh needs 'site' (drainage_area, km2) and 'tc' (time_of_concentration, h)")
if len(area) == 1 and len(tc) == 1:
    tc.index = area.index   # one basin: the two tables may key it differently (gage id, polygon id)
rows, summary = [], []
for s in area.index:
    if s not in tc.index:
        fail(f'no time of concentration for {s}')
    A, Tc = float(area[s]), float(tc[s])
    dD = float(p['unit_duration_h']) if p.get('unit_duration_h') is not None else 0.133 * Tc
    dt = float(p['time_step_min']) / 60 if p.get('time_step_min') is not None else dD
    Tp = dD / 2 + 0.6 * Tc
    qp = K * A / Tp
    n = int(np.ceil(5 * Tp / dt)) + 1
    t = np.arange(n) * dt
    q = qp * np.interp(t / Tp, x, y, right=0.0)
    vol = float(q.sum() * dt * 3600)          # m3 per mm of excess (rectangle rule, as NEH step 3)
    unit = A * 1e6 * 1e-3
    rows.append(pd.DataFrame({'site': s, 'time_h': t, 'unit_hydrograph_ordinate': q}))
    summary.append({'site': s, 'drainage_area_km2': A, 'time_of_concentration_h': Tc, 'unit_duration_h': dD, 'time_step_h': dt,
                    'time_to_peak_h': Tp, 'peak_m3s_per_mm': qp, 'volume_ratio': vol / unit})
res = pd.concat(rows, ignore_index=True)
path = out('unit_hydrograph_nrcs.csv')
res.to_csv(path, index=False)
sm = pd.DataFrame(summary)
spath = out('unit_hydrograph_summary.csv')
sm.to_csv(spath, index=False)
rec = {'output_file': path, 'summary': spath, 'rows': len(res), 'method': 'NRCS DUH, NEH 630 ch. 16, peak rate factor 484'}
if len(sm) == 1:
    rec.update({k: float(sm[k].iloc[0]) for k in ('time_to_peak_h', 'peak_m3s_per_mm', 'volume_ratio', 'unit_duration_h')})
complete(rec)
