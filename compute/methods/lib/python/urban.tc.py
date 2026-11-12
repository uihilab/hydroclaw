# HydroClaw library script: time of concentration (capability urban.time_of_concentration).
# Modes:
#   nrcs_lag      NRCS watershed lag method, NEH Part 630 chapter 15 eq. 15-4b:
#                 Tc = l^0.8 (S + 1)^0.7 / (1140 Y^0.5) h, l flow length (ft), S = 1000/CN - 10 (in),
#                 Y average watershed land slope (percent). (1140 = 1900 x 0.6: lag = 0.6 Tc.)
#   tr55_velocity TR-55 (1986) chapter 3 segmental velocity method: sheet flow Tt = 0.007 (nL)^0.8 /
#                 (P2^0.5 s^0.4) h (eq. 3-3); shallow concentrated flow V = 16.1345 s^0.5 (unpaved) or
#                 20.3282 s^0.5 (paved) ft/s (appendix F); channel flow by Manning V = 1.49 r^(2/3) s^0.5 / n
#                 (eq. 3-4); Tt = L / (3600 V) (eq. 3-1); Tc is the sum of the segment travel times.
# Inputs are SI (m, mm, m2, percent) unless units = 'us' (ft, in, ft2), which the published examples use.
import math
import pandas as pd

MODE = __MODE__
p = inputs()
us = str(p.get('units') or 'si').lower() == 'us'
FT = 0.3048
site = str(p.get('site_id') or 'basin')


def table(key):
    v = p.get(key)
    if not v:
        return None
    d = pd.read_csv(v, dtype={'site': str})
    if 'site' not in d.columns:
        d.insert(0, 'site', site)
    d['site'] = d['site'].astype(str)
    return d.set_index('site')


def column(d, name):
    hit = [c for c in d.columns if c == name or c.startswith(name + '_')]
    return hit[0] if hit else None


rows = []
if MODE == 'nrcs_lag':
    f = table('file')
    if f is None:
        fail("nrcs_lag needs the flow-path table 'file' with flow_path_length")
    lc = column(f, 'flow_path_length')
    if lc is None:
        fail("the flow-path table has no flow_path_length column")
    cn_t = table('cn')
    basin = table('basin')
    for s, row in f.iterrows():
        length = float(row[lc])
        l_ft = length if us else length / FT
        if cn_t is not None and s in cn_t.index and column(cn_t, 'curve_number'):
            cn = float(cn_t.loc[s, column(cn_t, 'curve_number')])
        elif p.get('curve_number') is not None:
            cn = float(p['curve_number'])
        else:
            fail(f'no curve number for {s}: give the cn table or curve_number')
        if column(f, 'watershed_slope_pct'):
            y = float(row[column(f, 'watershed_slope_pct')])
        elif basin is not None and s in basin.index and column(basin, 'slope'):
            y = 100 * math.tan(math.radians(float(basin.loc[s, column(basin, 'slope')])))
        elif p.get('watershed_slope_pct') is not None:
            y = float(p['watershed_slope_pct'])
        else:
            fail(f'no average watershed slope for {s}: give watershed_slope_pct or the basin table (slope in degrees)')
        S = 1000.0 / cn - 10.0
        tc = l_ft ** 0.8 * (S + 1) ** 0.7 / (1140.0 * y ** 0.5)
        note = []
        if not 50 <= cn <= 95:
            note.append('CN outside 50-95, where NEH 630 chapter 15 cautions against the lag equation')
        rows.append({'site': s, 'time_of_concentration': tc, 'lag_h': 0.6 * tc, 'flow_length_ft': l_ft,
                     'curve_number': cn, 'retention_S_in': S, 'watershed_slope_pct': y, 'note': '; '.join(note)})
elif MODE == 'tr55_velocity':
    segs = p.get('segments')
    if not segs:
        fail('tr55_velocity needs segments: a list of {type: sheet|shallow|channel, length, slope, ...}')
    if p.get('p2') is None and any(str(g.get('type')).lower() == 'sheet' for g in segs):
        fail('sheet flow needs p2, the 2-year 24-hour rainfall depth')
    p2 = None if p.get('p2') is None else float(p['p2']) / (1 if us else 25.4)
    total, parts = 0.0, []
    for i, g in enumerate(segs):
        kind = str(g.get('type', '')).lower()
        L = float(g['length']) / (1 if us else FT)
        s = float(g['slope'])
        if kind == 'sheet':
            n = float(g['n'])
            tt = 0.007 * (n * L) ** 0.8 / (p2 ** 0.5 * s ** 0.4)
            v = L / (3600 * tt)
            flag = 'sheet flow longer than 100 ft (NEH 630 ch. 15) / 300 ft (TR-55)' if L > 100 else ''
        elif kind == 'shallow':
            if g.get('velocity') is not None:
                v = float(g['velocity']) / (1 if us else FT)
            else:
                v = (20.3282 if str(g.get('surface', 'unpaved')).lower() == 'paved' else 16.1345) * s ** 0.5
            tt = L / (3600 * v)
            flag = ''
        elif kind == 'channel':
            a = float(g['area']) / (1 if us else FT ** 2)
            pw = float(g['wetted_perimeter']) / (1 if us else FT)
            n = float(g['n'])
            rh = a / pw
            v = 1.49 * rh ** (2 / 3) * s ** 0.5 / n
            tt = L / (3600 * v)
            flag = ''
        else:
            fail(f"segment {i + 1}: type must be sheet, shallow or channel, got {g.get('type')}")
        total += tt
        parts.append({'segment': g.get('id', i + 1), 'type': kind, 'length_ft': L, 'slope': s, 'velocity_ft_s': v, 'travel_time_h': tt, 'note': flag})
    seg = pd.DataFrame(parts)
    spath = out('tr55_segments.csv')
    seg.to_csv(spath, index=False)
    rows.append({'site': site, 'time_of_concentration': max(total, 0.1), 'sum_travel_time_h': total,
                 'note': 'TR-55 minimum Tc of 0.1 h applied' if total < 0.1 else ''})
else:
    fail(f'unknown mode {MODE}')

res = pd.DataFrame(rows)
path = out('time_of_concentration.csv')
res.to_csv(path, index=False)
rec = {'output_file': path, 'rows': len(res), 'method': MODE, 'units_in': 'us' if us else 'si'}
if len(res) == 1:
    rec['time_of_concentration_h'] = float(res['time_of_concentration'].iloc[0])
if MODE == 'tr55_velocity':
    rec['segments'] = spath
    rec['segment_travel_times_h'] = [round(x, 4) for x in seg['travel_time_h']]
complete(rec)
