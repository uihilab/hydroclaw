# Tidal harmonic analysis with UTide (Codiga 2011): ordinary least squares with nodal
# corrections, Monte Carlo confidence intervals and Rayleigh-criterion constituent selection
# unless a list is given. Times are read as UTC; phases are Greenwich phase lags (degrees).
import json
import numpy as np
import pandas as pd
import utide

p = inputs()
d = pd.read_csv(p['file'])
tc = next((c for c in d.columns if str(c).lower() in ('time', 'time_utc', 'datetime', 'date', 'timestamp')), None)
if tc is None:
    fail(f"input 'file' has no time column (columns: {', '.join(map(str, d.columns))})")
names = [p.get('file_column'), p.get('column'), 'sea_level', 'water_level', 'height', 'value']
vc = None
for n in [n for n in names if n]:
    vc = next((c for c in d.columns if c == n or str(c).startswith(n + '_')), None)
    if vc:
        break
if vc is None:
    fail(f"input 'file' has no sea-level column (looked for sea_level, water_level, height; columns: {', '.join(map(str, d.columns))})")
lat = p.get('latitude')
if lat is None:
    fail('tidal harmonic analysis needs the station latitude (parameter latitude)')
t = pd.to_datetime(d[tc], utc=True, errors='coerce').dt.tz_localize(None)
h = pd.to_numeric(d[vc], errors='coerce')
ok = t.notna() & h.notna()
t, h = t[ok].to_numpy(), h[ok].to_numpy(float)
if len(h) < 24 * 15:
    fail(f'{len(h)} valid hourly values; harmonic analysis needs at least 15 days')

constit = p.get('constituents') or 'auto'
coef = utide.solve(t, h, lat=float(lat), method='robust' if p.get('robust') else 'ols', conf_int='MC',
                   constit=constit, nodal=bool(p.get('nodal', True)), trend=False,
                   Rayleigh_min=float(p.get('rayleigh', 1)), verbose=False)
units = vc.split('_')[-1] if '_' in vc else ''
sfx = f'_{units}' if units in ('m', 'ft', 'cm', 'mm') else ''
tab = pd.DataFrame({'constituent': coef['name'], f'amplitude{sfx}': coef['A'], f'amplitude_ci{sfx}': coef['A_ci'],
                    'phase_gmt_deg': coef['g'], 'phase_ci_deg': coef['g_ci'], 'snr': coef['diagn']['SNR'] if 'diagn' in coef else np.nan,
                    'frequency_cph': coef['aux']['frq']})
tab = tab.sort_values(f'amplitude{sfx}', ascending=False)
path = out('harmonics.csv')
tab.to_csv(path, index=False)
fit = {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in coef.items() if k in ('name', 'A', 'g', 'A_ci', 'g_ci', 'mean')}
fit.update({'latitude': float(lat), 'nodal': bool(p.get('nodal', True)), 'method': 'robust' if p.get('robust') else 'ols',
            'frequency_cph': coef['aux']['frq'].tolist(), 'units': units or None})
fpath = out('utide_fit.json')
open(fpath, 'w').write(json.dumps(fit, default=float))
top = tab.head(5)
complete({'output_file': str(path), 'harmonics': str(path), 'fit': str(fpath), 'constituents': int(len(tab)),
          'values': int(len(h)), 'mean': float(coef['mean']), 'largest': dict(zip(top.constituent, top[f'amplitude{sfx}'].round(4))),
          'utide_version': getattr(utide, '__version__', None)})
