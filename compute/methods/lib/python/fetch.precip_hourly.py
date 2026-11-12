# Hourly gauge precipitation in UTC and mm, long format (date, site, precipitation).
#   iem_asos: routine one-hour totals (p01i) of ASOS/AWOS stations from the Iowa Environmental Mesonet
#             ASOS service; 'M' is missing, trace (0.0001 in) is kept as 0 mm with a trace flag.
#   hpd:      NCEI COOP HPD v2 station files; hours end on local standard time and are converted to UTC
#             with the inventory's UTC offset; flagged, accumulated and missing hours are missing.
#   ghcnh:    NCEI GHCNh yearly station files (pipe-delimited); precipitation (mm) with its quality code;
#             values with a failed quality code are dropped.
# Params: stations, start, end, source (iem_asos | ghcnh; default from the library entry).
import io
import re
import pandas as pd
from urllib.parse import urlencode
from urllib.request import urlopen
from urllib.error import HTTPError
p = inputs()
mode = str(p.get('source') or __MODE__ or 'iem_asos')
st = p.get('stations') or p.get('station')
stations = [s.strip() for s in (st if isinstance(st, (list, tuple)) else str(st or '').split(',')) if s.strip()]
if not stations: fail('stations are required (IEM ASOS ids such as AUS, or GHCN ids such as USW00013904)')
if not (p.get('start') and p.get('end')): fail('start and end are required')
t0 = pd.Timestamp(p['start']); t1 = pd.Timestamp(p['end'])
t0 = t0.tz_localize('UTC') if t0.tzinfo is None else t0.tz_convert('UTC')
t1 = t1.tz_localize('UTC') if t1.tzinfo is None else t1.tz_convert('UTC')
if len(str(p['end'])) <= 10: t1 = t1 + pd.Timedelta(days=1)
def get(url):
    return urlopen(url, timeout=180).read().decode('utf-8', 'replace')
frames = []; notes = {}
if mode == 'iem_asos':
    # one request for all stations (the IEM service rate-limits repeated requests)
    q = [('station', s) for s in stations] + [('data', 'p01i'), ('year1', t0.year), ('month1', t0.month), ('day1', t0.day), ('hour1', t0.hour),
         ('year2', t1.year), ('month2', t1.month), ('day2', t1.day), ('hour2', t1.hour), ('tz', 'Etc/UTC'), ('format', 'onlycomma'),
         ('latlon', 'yes'), ('missing', 'M'), ('trace', 'T'), ('report_type', 3)]
    url = 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?' + urlencode(q)
    try:
        text = get(url)
    except HTTPError as err:
        if err.code == 429: fail('The IEM ASOS service refused the request as too frequent (HTTP 429); retry after a minute')
        raise
    d = pd.read_csv(io.StringIO(text), dtype={'p01i': str})
    if not d.empty:
        raw = d['p01i'].astype(str).str.strip()
        trace = raw.eq('T')
        val = pd.to_numeric(raw.where(~trace, '0'), errors='coerce') * 25.4
        frames.append(pd.DataFrame({'date': pd.to_datetime(d['valid'], utc=True), 'site': d['station'], 'precipitation': val.round(3),
                                    'trace': trace, 'lat': d.get('lat'), 'lon': d.get('lon')}))
        for s, g in d.assign(v=val, tr=trace).groupby('station'):
            notes[s] = {'reports': int(len(g)), 'missing': int(g['v'].isna().sum()), 'trace': int(g['tr'].sum())}
    source = 'Iowa Environmental Mesonet ASOS service (routine reports, p01i)'
elif mode == 'ghcnh':
    for s in stations:
        for y in range(t0.year, t1.year + 1):
            url = f'https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/{y}/psv/GHCNh_{s}_{y}.psv'
            d = pd.read_csv(io.StringIO(get(url)), sep='|', low_memory=False)
            if d.empty or 'precipitation' not in d: continue
            d = d[d['precipitation'].notna()]
            val = pd.to_numeric(d['precipitation'], errors='coerce').where(lambda x: x != -9999)
            qc = d['precipitation_Quality_Code'].astype(str).str.strip()
            src = d['precipitation_Source_Code'].astype(str).str.replace('.0', '', regex=False)
            rtype = d['precipitation_Report_Type'].astype(str).str.strip()
            # Documentation Table 3: legacy codes 2/6 suspect and 3/7 erroneous; for C-HPD (source 382)
            # X N Y K G O Z failed checks, M missing, D deleted, A multi-hour accumulation.
            bad = qc.isin(['2', '3', '6', '7']) | ((src == '382') & qc.isin(['X', 'N', 'Y', 'K', 'G', 'O', 'Z', 'M', 'D', 'A']))
            # METAR special reports (FM16) carry running totals since the last routine report; the
            # routine report (FM15) closes the hour (documentation section IX), so specials are dropped.
            keep = ~rtype.eq('FM16') if rtype.eq('FM15').any() else pd.Series(True, index=d.index)
            t = pd.to_datetime(d['DATE'], utc=True, errors='coerce')
            trace = d['precipitation_Measurement_Code'].astype(str).str.strip().eq('T')
            frames.append(pd.DataFrame({'date': t, 'site': d['STATION'], 'precipitation': val.where(~bad), 'trace': trace,
                                        'quality_code': qc, 'report_type': rtype, 'lat': d.get('LATITUDE'), 'lon': d.get('LONGITUDE')})[keep])
            notes[f'{s}_{y}'] = {'records': int(len(d)), 'kept': int(keep.sum()), 'failed_qc': int((bad & keep).sum())}
    source = 'NCEI GHCNh by-year station files'
elif mode == 'hpd':
    # COOP HPD v2 station files: one row per local-standard-time day, HRhhVal = total for hour hh:00-hh+1:00
    # (hundredths of an inch, -9999 missing); the station's UTC offset comes from the station inventory.
    inv_dir = 'https://www.ncei.noaa.gov/data/coop-hourly-precipitation/v2/station-inventory/'
    inv_name = sorted(set(re.findall(r'HPD_v02r02_stationinv_c\d{8}\.csv', get(inv_dir))))[-1]
    inv = pd.read_csv(io.StringIO(get(inv_dir + inv_name))).set_index('StnID')
    BAD = set('XNYKGOZMDQRA')   # failed checks, missing, deleted, suspect timing, multi-hour accumulations
    for s in stations:
        if s not in inv.index: fail(f'{s} is not in the HPD station inventory {inv_name}')
        off = float(inv.loc[s, 'UTC_Offset'])
        d = pd.read_csv(f'https://www.ncei.noaa.gov/data/coop-hourly-precipitation/v2/access/{s}.csv', dtype=str, keep_default_na=False)
        day = pd.to_datetime(d['DATE'], errors='coerce')
        d = d[(day >= (t0 + pd.Timedelta(hours=off)).tz_localize(None).floor('D') - pd.Timedelta(days=1)) & (day <= (t1 + pd.Timedelta(hours=off)).tz_localize(None))]
        day = pd.to_datetime(d['DATE'])
        for h in range(24):
            v = pd.to_numeric(d[f'HR{h:02d}Val'], errors='coerce')
            mf = d[f'HR{h:02d}MF'].str.strip(); qf = d[f'HR{h:02d}QF'].str.strip()
            bad = qf.isin(BAD) | mf.isin(['a', '.', 'A']) | (v == -9999)
            end_local = day + pd.Timedelta(hours=h + 1)
            frames.append(pd.DataFrame({'date': (end_local - pd.Timedelta(hours=off)).dt.tz_localize('UTC'), 'site': s,
                                        'precipitation': (v * 0.254).where(~bad).round(3), 'trace': mf.eq('T'), 'quality_flag': qf,
                                        'lat': pd.to_numeric(d['LATITUDE'], errors='coerce'), 'lon': pd.to_numeric(d['LONGITUDE'], errors='coerce')}))
        notes[s] = {'utc_offset_h': off, 'days': int(len(d)), 'inventory': inv_name}
    source = 'NCEI COOP Hourly Precipitation Data v2 (station files, hour-ending times converted from local standard time to UTC)'
else:
    fail(f'source {mode} has no library script; use iem_asos, ghcnh or hpd')
if not frames: fail(f'No precipitation reports for {stations} between {t0} and {t1}')
res = pd.concat(frames, ignore_index=True)
res = res[(res.date >= t0) & (res.date < t1)].sort_values(['site', 'date'])
if res.empty: fail('No reports inside the requested period')
res['date'] = res['date'].dt.strftime('%Y-%m-%dT%H:%M:%SZ')
path = out('precipitation_hourly.csv'); res.to_csv(path, index=False)
tot = res.groupby('site')['precipitation'].sum(min_count=1).round(2).to_dict()
complete({'output_file': str(path), 'rows': int(len(res)), 'source': source, 'stations': stations, 'time_zone': 'UTC', 'units': 'mm',
          'start': res.date.iloc[0], 'end': res.date.iloc[-1], 'total_mm': tot, 'per_station': notes,
          'max_hourly_mm': float(res['precipitation'].max())})
