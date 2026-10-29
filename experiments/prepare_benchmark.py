"""
Download the inputs and published reference values of the benchmark workflows,
choose the sites by fixed rules, and write the site lists into the task files.

Inputs (what agents may read) and references (what runs are scored against)
are written to separate folders; published answer columns are never left in
the inputs.

  python experiments/prepare_benchmark.py --inputs <dir> --references <dir> [--camels-zip <path>]

Workflows
  camels   CAMELS hydrologic signatures (Addor et al., 2017). Reference:
           camels_hydro.txt (Zenodo record 15529996). Inputs: per-basin USGS flow
           and Daymet forcing, extracted for the chosen basins from
           basin_timeseries_v1p2_metForcing_obsFlow.zip (3.4 GB, same record;
           download it once and pass --camels-zip), plus camels_topo.txt and
           camels_name.txt.
  b17c     Bulletin 17C flood quantiles (EMA at-station) of USGS SIR 2020-5092,
           Table 1.4 (Lombard and Hodgkins, 2020). Inputs: NWIS annual peak files.
  spi      NOAA nClimDiv SPI-3 and SPI-12 by climate division. Inputs: nClimDiv
           monthly precipitation.
  et0      Reclamation AgriMet ASCE standardized grass reference ET (ETos),
           monthly totals. Inputs: AgriMet daily weather without the ET columns,
           and station coordinates and elevation.
Python standard library only.
"""
import argparse
import csv
import io
import json
import re
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TASKS = ROOT / 'tasks'
CAMELS_RECORD = 'https://zenodo.org/records/15529996/files'
ME_TABLE = 'https://pubs.usgs.gov/sir/2020/5092/sir20205092_table1.4.csv'
NWIS_PEAK = 'https://nwis.waterdata.usgs.gov/nwis/peak?site_no={}&agency_cd=USGS&format=rdb'
CLIMDIV = 'https://www.ncei.noaa.gov/monitoring-content/data/us/climdiv/monthly/current/'
AGRIMET_MAP = 'https://www.usbr.gov/pn/agrimet/agrimetmap/usbr_map.json'
AGRIMET_DAILY = ('https://www.usbr.gov/pn-bin/daily.pl?station={}&format=csv&year={y}&month=1&day=1&year={y}&month=12&day=31'
                 '&pcode=mx&pcode=mn&pcode=ta&pcode=ym&pcode=ua&pcode=sr&pcode=pp&pcode=etos')

N_CAMELS, N_B17C, N_SPI, N_ET0 = 30, 30, 12, 12
SPI_YEARS = (1991, 2020)
ET0_YEAR = 2022


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'HydroClaw-benchmark'}), timeout=120) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if k == tries - 1:
                raise RuntimeError(f'{url}: {e}') from e
            time.sleep(2 * (k + 1))


def every(items, n):
    """n items spread evenly over a sorted list (deterministic)."""
    items = sorted(items)
    if len(items) <= n:
        return items
    step = len(items) / n
    return [items[int(i * step)] for i in range(n)]


def set_sites(workflow, sites):
    for f in (TASKS / workflow).glob('*.json'):
        t = json.loads(f.read_text(encoding='utf-8'))
        t['sites'] = sites
        f.write_text(json.dumps(t, indent=2) + '\n', encoding='utf-8')


# ── CAMELS ──────────────────────────────────────────────────────────────────
def camels(inp, ref, zip_path):
    out_i, out_r = inp / 'camels', ref / 'camels'
    out_i.mkdir(parents=True, exist_ok=True)
    out_r.mkdir(parents=True, exist_ok=True)
    (out_r / 'camels_hydro.txt').write_bytes(get(f'{CAMELS_RECORD}/camels_hydro.txt'))
    for name in ('camels_topo.txt', 'camels_name.txt'):
        (out_i / name).write_bytes(get(f'{CAMELS_RECORD}/{name}'))
    ids = [line.split(';')[0] for line in (out_r / 'camels_hydro.txt').read_text().splitlines()[1:] if line.strip()]
    sites = every(ids, N_CAMELS)
    set_sites('camels', sites)
    if zip_path:
        basins = out_i / 'basins'
        basins.mkdir(exist_ok=True)
        wanted = {f'{s}_streamflow_qc.txt' for s in sites} | {f'{s}_lump_cida_forcing_leap.txt' for s in sites}
        with zipfile.ZipFile(zip_path) as z:
            for member in z.namelist():
                name = member.rsplit('/', 1)[-1]
                if name in wanted and ('/daymet/' in member or 'usgs_streamflow' in member):
                    (basins / name).write_bytes(z.read(member))
        print(f'camels: {len(list(basins.iterdir()))} basin files extracted')
    else:
        print('camels: reference and attributes written; pass --camels-zip to extract the basin time series')
    print(f'camels: {len(sites)} basins')


# ── Bulletin 17C (Maine) ────────────────────────────────────────────────────
def b17c(inp, ref):
    out_i, out_r = inp / 'b17c', ref / 'b17c'
    (out_i / 'peaks').mkdir(parents=True, exist_ok=True)
    out_r.mkdir(parents=True, exist_ok=True)
    rows = list(csv.reader(io.StringIO(get(ME_TABLE).decode('utf-8-sig'))))
    cols = ['site_no', 'q50', 'q20', 'q10', 'q4', 'q2', 'q1', 'q0_5', 'q0_2']
    ema = {}
    for r in rows:
        if len(r) > 11 and re.fullmatch(r'\d{8,15}', r[0].strip()) and r[3].strip().upper() == 'EMA':
            vals = [v.replace(',', '').strip() for v in r[4:12]]
            if all(re.fullmatch(r'[\d.]+', v) for v in vals):
                ema[r[0].strip()] = vals
    sites = every(list(ema), N_B17C)
    with open(out_r / 'b17c_ema_at_station.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(cols)
        for s in sites:
            w.writerow([s, *ema[s]])
    for s in sites:
        (out_i / 'peaks' / f'{s}.rdb').write_bytes(get(NWIS_PEAK.format(s)))
        time.sleep(0.3)
    set_sites('b17c', sites)
    print(f'b17c: {len(sites)} gages (of {len(ema)} with EMA at-station quantiles)')


# ── SPI (nClimDiv) ──────────────────────────────────────────────────────────
def climdiv_file(prefix):
    listing = get(CLIMDIV).decode('utf-8', 'replace')
    names = sorted(set(re.findall(rf'(climdiv-{prefix}-v[\d.]+-\d{{8}})', listing)))
    if not names:
        raise RuntimeError(f'no {prefix} file in {CLIMDIV}')
    return names[-1], get(CLIMDIV + names[-1]).decode('utf-8', 'replace')


def parse_climdiv(text):
    """{(division, year): [12 monthly values]}, division = state(2) + division(2)."""
    out = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) != 13 or len(parts[0]) != 10:
            continue
        code = parts[0]
        out[(code[:4], int(code[6:10]))] = [float(v) for v in parts[1:]]
    return out


def spi(inp, ref):
    out_i, out_r = inp / 'spi', ref / 'spi'
    out_i.mkdir(parents=True, exist_ok=True)
    out_r.mkdir(parents=True, exist_ok=True)
    name_p, pcpn = climdiv_file('pcpndv')
    (out_i / 'climdiv-pcpndv.txt').write_text(pcpn)
    (out_i / 'SOURCE.txt').write_text(f'{CLIMDIV}{name_p}\nFormat: per line, code (state 2, division 2, element 2, year 4) and 12 monthly precipitation totals (inches); -9.99 = missing.\n')
    sp = {k: parse_climdiv(climdiv_file(f'sp{k:02d}dv')[1]) for k in (3, 12)}
    divisions = sorted({d for d, _ in sp[3]})
    sites = every(divisions, N_SPI)
    y0, y1 = SPI_YEARS
    with open(out_r / 'spi_nclimdiv.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['division', 'year', 'month', 'spi3', 'spi12'])
        for d in sites:
            for y in range(y0, y1 + 1):
                a, b = sp[3].get((d, y)), sp[12].get((d, y))
                for m in range(12):
                    v3 = a[m] if a else None
                    v12 = b[m] if b else None
                    ok = lambda v: v is not None and v > -99  # noqa: E731
                    w.writerow([d, y, m + 1, v3 if ok(v3) else '', v12 if ok(v12) else ''])
    set_sites('spi', sites)
    print(f'spi: {len(sites)} divisions, {y0}-{y1}')


# ── Reference ET (AgriMet) ──────────────────────────────────────────────────
def et0(inp, ref):
    out_i, out_r = inp / 'et0', ref / 'et0'
    (out_i / 'daily').mkdir(parents=True, exist_ok=True)
    out_r.mkdir(parents=True, exist_ok=True)
    feats = json.loads(get(AGRIMET_MAP))['features']
    stations = {}
    for ft in feats:
        p = ft.get('properties', {})
        if p.get('program') == 'agrimet' and p.get('siteid') and p.get('elevation'):
            lon, lat = ft['geometry']['coordinates'][:2]
            stations[p['siteid']] = {'siteid': p['siteid'], 'name': p.get('title', ''), 'lat': lat, 'lon': lon, 'elevation': p['elevation'], 'elevation_units': p.get('elevationUnits', ''), 'state': p.get('state', '')}
    chosen, monthly = [], {}
    for sid in every(list(stations), 4 * N_ET0):
        if len(chosen) == N_ET0:
            break
        text = get(AGRIMET_DAILY.format(sid, y=ET0_YEAR)).decode('utf-8', 'replace')
        rows = list(csv.reader(io.StringIO(text)))
        head = next((i for i, r in enumerate(rows) if r and r[0].strip().lower().startswith('date')), None)
        if head is None:
            continue
        cols = [c.strip().upper() for c in rows[head]]
        et_col = next((i for i, c in enumerate(cols) if c.endswith('_ETOS')), None)
        data = [r for r in rows[head + 1:] if r and re.match(r'\d{4}-\d{2}-\d{2}', r[0].strip())]
        if et_col is None or len(data) < 360:
            continue
        sums, counts = {}, {}
        for r in data:
            m = int(r[0].strip()[5:7])
            try:
                v = float(r[et_col])
            except ValueError:
                continue
            sums[m] = sums.get(m, 0.0) + v * 25.4
            counts[m] = counts.get(m, 0) + 1
        full = {m: round(sums[m], 1) for m in sums if counts[m] >= 28}
        if len(full) < 6:
            continue
        chosen.append(sid)
        monthly[sid] = full
        keep = [i for i, c in enumerate(cols) if not re.search(r'_ET(OS|RS)?$', c)]
        with open(out_i / 'daily' / f'{sid}.csv', 'w', newline='') as f:
            w = csv.writer(f)
            w.writerow([rows[head][i].strip() for i in keep])
            for r in data:
                w.writerow([r[i].strip() if i < len(r) else '' for i in keep])
        time.sleep(0.3)
    with open(out_i / 'stations.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['siteid', 'name', 'state', 'lat', 'lon', 'elevation', 'elevation_units'])
        w.writeheader()
        for sid in chosen:
            w.writerow(stations[sid])
    (out_i / 'SOURCE.txt').write_text(
        f'Reclamation AgriMet daily data for {ET0_YEAR} ({AGRIMET_DAILY.split("?")[0]}). Codes: MX/MN max/min air temperature (F), '
        'TA mean relative humidity (%), YM mean dew point (F), UA mean wind speed (mph, 2 m), SR solar radiation (langleys), PP precipitation (in). '
        'Station coordinates and elevation (from usbr_map.json) in stations.csv. Many stations report only in the growing season.\n')
    with open(out_r / 'etos_monthly.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['siteid', 'month', 'etos_mm'])
        for sid in chosen:
            for m, v in sorted(monthly[sid].items()):
                w.writerow([sid, m, v])
    set_sites('et0', chosen)
    print(f'et0: {len(chosen)} stations, {ET0_YEAR}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--inputs', required=True)
    ap.add_argument('--references', required=True)
    ap.add_argument('--camels-zip', default=None, help='path to basin_timeseries_v1p2_metForcing_obsFlow.zip')
    ap.add_argument('--only', default='camels,b17c,spi,et0')
    a = ap.parse_args()
    inp, ref = Path(a.inputs).expanduser(), Path(a.references).expanduser()
    for wf in a.only.split(','):
        try:
            {'camels': lambda: camels(inp, ref, a.camels_zip), 'b17c': lambda: b17c(inp, ref), 'spi': lambda: spi(inp, ref), 'et0': lambda: et0(inp, ref)}[wf]()
        except Exception as e:  # noqa: BLE001
            print(f'{wf}: FAILED {e}', file=sys.stderr)


if __name__ == '__main__':
    main()
