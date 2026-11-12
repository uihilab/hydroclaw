# Categorical verification of a product against observations (Jolliffe and Stephenson 2012):
# each paired value is an event when it reaches the threshold; xskillscore.Contingency counts
# hits, misses, false alarms and correct negatives and gives POD, FAR, CSI, frequency bias and
# the Heidke skill score. Pairs are matched on date (and station when both tables have one);
# scores are reported per station and pooled over all pairs.
import numpy as np
import pandas as pd
import xarray as xr
import xskillscore as xs

p = inputs()
thr = float(p.get('threshold', 1))


def load(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    d['date'] = pd.to_datetime(d[dc], errors='coerce')
    col = p.get(f'{key}_column') or p.get('column')
    if not col:
        skip = {'date', dc, 'lat', 'lon', 'latitude', 'longitude', 'station', 'site', 'site_no', 'elevation'}
        num = [c for c in d.columns if c not in skip and pd.api.types.is_numeric_dtype(d[c])]
        if len(num) != 1:
            fail(f"input '{key}' has {len(num)} value columns ({', '.join(map(str, num))}); give {key}_column")
        col = num[0]
    st = next((c for c in d.columns if str(c).lower() in ('station', 'site', 'site_no', 'station_id')), None)
    keep = d[['date'] + ([st] if st else [])].copy()
    keep['v'] = pd.to_numeric(d[col], errors='coerce')
    if st:
        keep = keep.rename(columns={st: 'station'})
    return keep, col


prod, pc = load('file')
obs, oc = load('obs')
on = ['date'] + (['station'] if 'station' in prod.columns and 'station' in obs.columns else [])
m = prod.merge(obs, on=on, suffixes=('_p', '_o')).dropna(subset=['v_p', 'v_o'])
if len(m) < 10:
    fail(f'{len(m)} paired values after matching on {", ".join(on)}; too few to score')
edges = np.array([-np.inf, thr, np.inf])


def scores(g, label):
    o = xr.DataArray(g['v_o'].to_numpy(), dims='time')
    f = xr.DataArray(g['v_p'].to_numpy(), dims='time')
    # bins are [-inf, thr) and [thr, inf): an event is a value at or above the threshold
    c = xs.Contingency(o, f, edges, edges, dim='time')
    t = c.table.values  # observation category x forecast category
    hits, misses, fa, cn = t[1, 1], t[1, 0], t[0, 1], t[0, 0]
    return {'group': label, 'pairs': int(len(g)), 'hits': int(hits), 'misses': int(misses), 'false_alarms': int(fa),
            'correct_negatives': int(cn), 'pod': float(c.hit_rate()), 'far': float(c.false_alarm_ratio()),
            'csi': float(c.threat_score()), 'frequency_bias': float(c.bias_score()), 'hss': float(c.heidke_score())}


rows = []
if 'station' in on:
    for s, g in m.groupby('station'):
        rows.append(scores(g, str(s)))
rows.append(scores(m, 'all'))
res = pd.DataFrame(rows)
path = out('contingency_scores.csv')
res.to_csv(path, index=False)
a = rows[-1]
complete({'output_file': str(path), 'threshold': thr, 'event_rule': 'value >= threshold', 'pairs': a['pairs'],
          'matched_on': on, 'product_column': pc, 'obs_column': oc,
          'pooled': {k: round(a[k], 3) for k in ('pod', 'far', 'csi', 'frequency_bias', 'hss')},
          'xskillscore_version': xs.__version__})
