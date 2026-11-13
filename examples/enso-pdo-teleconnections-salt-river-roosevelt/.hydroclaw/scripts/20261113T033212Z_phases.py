# Climate-mode phases by the NOAA CPC episode rule (CPC ONI table; Huang et al. 2017): a warm
# (cold) episode is a run of at least min_months consecutive overlapping 3-month seasons with the
# index at or above +threshold (at or below -threshold); every other season is neutral. CPC applies
# the rule to the ONI rounded to 0.1 degC (round_to, default 0.1, half away from zero; 0 keeps
# full precision). For the ONI (or a Nino index) the phases are el_nino / la_nina; for another
# index (PDO, NAO) the same rule gives positive / negative. Writes the monthly phase series and
# the episode table.
import os
import numpy as np
import pandas as pd

p = inputs()


def read_table(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing")
    if str(path).lower().endswith(('.nc', '.nc4', '.zarr')):
        fail(f"input '{key}' is a grid; this method reads a series CSV (date and value columns)")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    d.index = pd.to_datetime(d[dc], errors='coerce')
    return d.drop(columns=[dc])


SKIP = {'lat', 'lon', 'latitude', 'longitude', 'elevation', 'elevation_m', 'station', 'site', 'site_no', 'year', 'month'}


def value_column(d, key, prefer=()):
    col = p.get(f'{key}_column') or (p.get('column') if key == 'file' else None)
    if col:
        if col not in d.columns:
            fail(f"input '{key}' has no column '{col}' (columns: {', '.join(map(str, d.columns))})")
        return col
    num = [c for c in d.columns if str(c).lower() not in SKIP and pd.api.types.is_numeric_dtype(d[c])]
    if len(num) == 1:
        return num[0]
    pref = [c for c in num if str(c).lower() in prefer]
    if len(pref) == 1:
        return pref[0]
    # a transform keeps the raw column beside its result (flow_cfs, flow_cfs_anomaly): use the result
    derived = [c for c in num if str(c).lower().endswith(('_anomaly', '_z', '_zscore', '_standardized'))]
    if len(derived) == 1:
        return derived[0]
    fail(f"input '{key}' has {len(num)} value columns ({', '.join(map(str, num))}); give {key}_column")


def monthly(key, prefer=()):
    d = read_table(key)
    col = value_column(d, key, prefer)
    s = pd.to_numeric(d[col], errors='coerce')
    s.index = s.index.to_period('M')
    n = s.groupby(level=0).count()
    s = s.groupby(level=0).mean()   # a monthly file is unchanged; a finer one becomes monthly means
    return s, col, int(n.max()) if len(n) else 0


def season_months(v):
    if v in (None, '', []):
        return None
    if isinstance(v, (list, tuple)):
        return [int(m) for m in v]
    v = str(v).upper().strip()
    if v.replace(',', '').isdigit():
        return [int(m) for m in v.split(',')]
    letters = 'JFMAMJJASOND' * 2
    i = letters.find(v)
    if i < 0 or not 1 <= len(v) <= 12:
        fail(f"season '{v}' is not a run of month initials (e.g. DJF, JJAS) or a list of month numbers")
    return [(i + k) % 12 + 1 for k in range(len(v))]


s, col, per_month = monthly('file', prefer=('value', 'index', 'oni', 'anom', 'pdo', 'nao'))
if per_month > 1:
    fail('the index file has several values per month; this rule reads a monthly index')
s = s.reindex(pd.period_range(s.index.min(), s.index.max(), freq='M'))
thr = float(p.get('threshold', 0.5))
nmin = int(p.get('min_months', 5))
rnd = float(p.get('round_to', 0.1))
v = np.sign(s) * np.floor(np.round(s.abs() / rnd, 6) + 0.5) * rnd if rnd > 0 else s
name = os.path.basename(str(p['file'])).lower()
hdr = ' '.join(map(str, read_table('file').columns)).lower()
enso = any(k in name for k in ('oni', 'nino', 'enso')) or 'sst_total' in hdr
pos, neg = ('el_nino', 'la_nina') if enso else ('positive', 'negative')
phase = pd.Series('neutral', index=s.index, dtype=object)
episode = pd.Series(0, index=s.index)
events = []
for sign, lab in ((1, pos), (-1, neg)):
    hit = (sign * v >= thr - 1e-9).fillna(False).astype(bool)
    run_id = (hit != hit.shift(fill_value=False)).cumsum()
    for _, run in hit.groupby(run_id):
        if bool(run.iloc[0]) and len(run) >= nmin:
            phase[run.index] = lab
            seg = s[run.index]
            events.append({'phase': lab, 'start': str(run.index[0]), 'end': str(run.index[-1]), 'months': len(run),
                           'peak': round(float(seg.max() if sign > 0 else seg.min()), 3)})
events.sort(key=lambda e: e['start'])
for i, e in enumerate(events, 1):
    episode[pd.period_range(e['start'], e['end'], freq='M')] = i
    e['episode'] = i
phase[s.isna()] = 'missing'
L = 'JFMAMJJASOND'
season = [L[(m - 2) % 12] + L[(m - 1) % 12] + L[m % 12] for m in s.index.month]
res = pd.DataFrame({'date': s.index.to_timestamp().strftime('%Y-%m-%d'), 'season': season, 'value': s.to_numpy(),
                    'phase': phase.to_numpy(), 'episode': episode.to_numpy()})
path = out('phases.csv')
res.to_csv(path, index=False)
epath = out('episodes.csv')
pd.DataFrame(events, columns=['episode', 'phase', 'start', 'end', 'months', 'peak']).to_csv(epath, index=False)
complete({'output_file': str(path), 'episodes_file': str(epath), 'index_column': col, 'rule': f'>= {thr} (<= -{thr}) for >= {nmin} consecutive months',
          'rounded_to': rnd or None, 'months': {k: int(n) for k, n in phase.value_counts().items()},
          'episodes': {pos: sum(e['phase'] == pos for e in events), neg: sum(e['phase'] == neg for e in events)},
          'episode_list': [f"{e['phase']} {e['start']}..{e['end']}" for e in events]})
