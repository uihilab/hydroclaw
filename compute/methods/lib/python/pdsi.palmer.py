# Palmer Drought Severity Index (Palmer 1965) with climate_indices.palmer.pdsi: two-layer soil water
# balance on monthly P and PET, CAFEC coefficients calibrated over the calibration years, moisture
# anomaly Z, and PDSI, PHDI and PMDI with Palmer's duration factors and backtracking.
# Inputs: file (monthly precipitation, mm), pet_file (monthly PET, mm); the column of each is the
# one numeric column, or file_column / pet_file_column. Params: awc (mm; climate_indices takes inches),
# calibration_start, calibration_end (dates or years; default the whole record). The record starts at
# the first January; trailing months of a partial last year are padded and not reported.
import numpy as np, pandas as pd
from climate_indices import palmer
p = inputs()
def monthly(key):
    if not p.get(key): fail(f"input '{key}' is missing")
    d = pd.read_csv(p[key])
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None)
    if dc is None: fail(f"input '{key}' has no date column")
    col = p.get(f'{key}_column')
    if not col:
        num = value_columns([c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])], d)
        if len(num) > 1:
            pref = [c for c in num if ('pet' in c.lower() or 'evapo' in c.lower()) == (key == 'pet_file')]
            num = pref if len(pref) == 1 else num
        if len(num) != 1: fail(f"input '{key}' has {len(num)} numeric columns ({', '.join(num)}); give {key}_column")
        col = num[0]
    s = pd.Series(pd.to_numeric(d[col], errors='coerce').to_numpy(), index=pd.to_datetime(d[dc], errors='coerce').dt.to_period('M'))
    return s[s.index.notna()].groupby(level=0).mean()
P, E = monthly('file'), monthly('pet_file')
both = pd.concat([P.rename('p'), E.rename('pet')], axis=1).dropna()
if both.empty: fail('precipitation and PET share no months')
first = both.index[0] if both.index[0].month == 1 else pd.Period(f'{both.index[0].year + 1}-01', 'M')
f = both.reindex(pd.period_range(first, both.index[-1], freq='M'))
if f.isna().any().any():
    gaps = f[f.isna().any(axis=1)].index
    fail(f'{len(gaps)} months inside the record lack precipitation or PET (first {gaps[0]}); fill them first')
y0, yN = f.index[0].year, f.index[-1].year
yr = lambda v, dflt: int(str(v)[:4]) if v else dflt
c0, c1 = max(y0, yr(p.get('calibration_start'), y0)), min(yN, yr(p.get('calibration_end'), yN))
if c1 - c0 < 9: fail(f'calibration period {c0}-{c1} is shorter than 10 years')
awc_mm = float(p.get('awc') or 150)
pad = (yN - y0 + 1) * 12 - len(f)
P_in = np.concatenate([f.p.to_numpy() / 25.4, np.full(pad, np.nan)])
E_in = np.concatenate([f.pet.to_numpy() / 25.4, np.full(pad, np.nan)])
res = palmer.pdsi(P_in, E_in, awc_mm / 25.4, y0, c0, c1)
pdsi, phdi, pmdi, z = (np.asarray(r, float).ravel()[:len(f)] for r in res[:4])
tab = pd.DataFrame({'date': f.index.to_timestamp().strftime('%Y-%m-%d'), 'pdsi': pdsi, 'phdi': phdi, 'pmdi': pmdi, 'zindex': z})
path = out('pdsi.csv'); tab.to_csv(path, index=False)
complete({'output_file': path, 'months': len(tab), 'start': tab.date.iloc[0], 'end': tab.date.iloc[-1], 'awc_mm': awc_mm,
          'calibration': f'{c0}-{c1}', 'pdsi_min': float(np.nanmin(pdsi)), 'pdsi_max': float(np.nanmax(pdsi)),
          'months_pdsi_le_minus2': int(np.sum(pdsi <= -2)), 'package': 'climate_indices.palmer.pdsi'})
