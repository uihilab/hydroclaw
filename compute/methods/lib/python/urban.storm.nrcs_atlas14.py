# HydroClaw library script: urban.storm.nrcs_atlas14 (capability urban.design_storm.hyetograph).
# NRCS 24-hour nested design-storm distribution built from NOAA Atlas 14 (or any) depths for
# 5 min to 24 h at one recurrence interval, following NEH Part 630 chapter 4 section 630.0407
# (Amend. 88, Aug 2019), the procedure programmed in WinTR-20. Steps 1-8 are coded as printed,
# with one correction: in step 5 the constant is c3 = CRR(11) - 121 a3 - 11 b3 (the handbook's
# figure 4-67 values follow this; the printed "11 - 121 a3 - 11 b3" is a typo).
import re
import numpy as np
import pandas as pd

p = inputs()
d = pd.read_csv(p['file'])
cols = {c.lower(): c for c in d.columns}


def minutes(v):
    m = re.match(r'^\s*([0-9.]+)\s*-?\s*(min|minute|minutes|hr|hour|hours|h|day|days|d)\b', str(v).lower())
    if not m:
        return None
    x, u = float(m.group(1)), m.group(2)
    return x if u.startswith('min') else x * 60 if u.startswith('h') else x * 1440


if 'duration_min' in cols:
    d['_min'] = pd.to_numeric(d[cols['duration_min']], errors='coerce')
elif 'duration_h' in cols:
    d['_min'] = pd.to_numeric(d[cols['duration_h']], errors='coerce') * 60
elif 'duration' in cols:
    d['_min'] = d[cols['duration']].map(minutes)
else:
    fail("the depth table needs a duration column ('duration' as 5-min, 2-hr, 24-hr; or duration_min / duration_h)")
rp_col = next((cols[c] for c in ('return_period_yr', 'return_period', 'ari_yr', 'ari') if c in cols), None)
if rp_col is not None:
    if p.get('return_period') is None:
        fail('the depth table holds several recurrence intervals; give return_period')
    rp = float(p['return_period'])
    d = d[np.isclose(pd.to_numeric(d[rp_col], errors='coerce'), rp)]
    if d.empty:
        fail(f'no depths for a {rp:g}-year recurrence interval in the table')
dep_col = next((c for c in d.columns if re.match(r'^(depth|precipitation)(_|$)', c.lower())), None)
if dep_col is None:
    fail("the depth table needs a depth column (depth_mm, depth_in or precipitation)")
scale = 25.4 if re.search(r'_in(ch(es)?)?$', dep_col.lower()) else 1.0
depth = {int(round(m)): float(v) * scale for m, v in zip(d['_min'], pd.to_numeric(d[dep_col], errors='coerce')) if pd.notna(m) and pd.notna(v)}
need = (5, 10, 15, 30, 60, 120, 180, 360, 720, 1440)
missing = [n for n in need if n not in depth]
if missing:
    fail(f'depths are missing for durations (minutes) {missing}; NEH 630.0407 needs 5, 10, 15, 30, 60 min and 2, 3, 6, 12, 24 h')
p24 = depth[1440]
r = {n: depth[n] / p24 for n in need}

# Step 2: preliminary cumulative rain ratios, each duration centred on hour 12.
crr = {6.0: 0.5 - r[720] / 2, 9.0: 0.5 - r[360] / 2, 10.5: 0.5 - r[180] / 2, 11.0: 0.5 - r[120] / 2,
       11.5: 0.5 - r[60] / 2, 11.75: 0.5 - r[30] / 2, 11.875: 0.5 - r[15] / 2, 11 + 55 / 60: 0.5 - r[10] / 2}
t = np.round(np.arange(0, 241) / 10, 1)
out_crr = {}
# Step 3: 0-9 h
a = (2 / 3 * crr[9.0] - crr[6.0]) / 18
b = (crr[6.0] - 36 * a) / 6
for x in t[t <= 9.0]:
    out_crr[x] = a * x * x + b * x
# Step 4: 9-10.5 h
a2 = (9 / 10.5 * crr[10.5] - crr[9.0]) / 13.5
b2 = (crr[9.0] - 81 * a2) / 9
for x in t[(t > 9.0) & (t <= 10.5)]:
    out_crr[x] = a2 * x * x + b2 * x
# Step 5: 10.5-11.5 h
a3 = 2 * (crr[11.5] - 2 * crr[11.0] + crr[10.5])
b3 = crr[11.5] - crr[10.5] - 22 * a3
c3 = crr[11.0] - 121 * a3 - 11 * b3
for x in t[(t > 10.5) & (t <= 11.5)]:
    out_crr[x] = a3 * x * x + b3 * x + c3
# Step 6: 11.6-11.9 h
inten = (out_crr[11.5] - out_crr[11.4]) / 0.1
f6 = min(-0.867 * inten + 0.4337, 0.399)
f7 = min(-0.4917 * inten + 0.8182, 0.799)
out_crr[11.6] = out_crr[11.5] + f6 * (crr[11.75] - out_crr[11.5])
out_crr[11.7] = out_crr[11.5] + f7 * (crr[11.75] - out_crr[11.5])
out_crr[11.8] = crr[11.75] + (11.8 - 11.75) / (11.875 - 11.75) * (crr[11.875] - crr[11.75])
t10 = 11 + 55 / 60
out_crr[11.9] = crr[11.875] + (11.9 - 11.875) / (t10 - 11.875) * (crr[t10] - crr[11.875])
# Step 7: symmetry, 12.1-24 h
for x in t[t >= 12.1]:
    out_crr[x] = 1.0 - out_crr[round(24.0 - x, 1)]
# Step 8: hour 12.0 from the 6-minute ratio
r6 = r[5] + 0.2 * (r[10] - r[5])
out_crr[12.0] = out_crr[12.1] - r6
ratio = np.array([out_crr[x] for x in t])
if np.any(np.diff(ratio) < -1e-12):
    fail('the depths give a decreasing cumulative distribution; check that depths increase with duration (smooth the Atlas 14 values first, NEH 630.0406)')

step = float(p.get('time_step_min') or 6)
k = int(round(step / 6))
if k < 1 or abs(k * 6 - step) > 1e-9:
    fail('time_step_min must be a multiple of 6 minutes (the NEH 630.0407 distribution is defined every 0.1 h)')
cum = ratio * p24
idx = np.arange(0, 241, k)
hours = t[idx]
cum_k = cum[idx]
inc = np.diff(cum_k, prepend=0.0)
start = pd.Timestamp(p.get('start') or '2000-01-01 00:00')
res = pd.DataFrame({'date': (start + pd.to_timedelta(hours, unit='h')).strftime('%Y-%m-%d %H:%M:%S'), 'hour': hours,
                    'precipitation': inc, 'cumulative_mm': cum_k, 'cumulative_ratio': ratio[idx]})
path = out('design_storm_nrcs_atlas14.csv')
res.to_csv(path, index=False)
complete({'output_file': path, 'rows': len(res), 'depth_24h_mm': p24, 'return_period': p.get('return_period'),
          'time_step_min': step, 'ratio_6h': float(out_crr[6.0]), 'ratio_9h': float(out_crr[9.0]), 'ratio_11_6h': float(out_crr[11.6]),
          'ratio_11_9h': float(out_crr[11.9]), 'ratio_12h': float(out_crr[12.0]), 'ratio_12_1h': float(out_crr[12.1]),
          'dates': 'nominal: the storm starts at the start parameter (default 2000-01-01 00:00)',
          'method': 'NEH 630 chapter 4, 630.0407 (WinTR-20 distribution from 5-min to 24-h depths)'})
