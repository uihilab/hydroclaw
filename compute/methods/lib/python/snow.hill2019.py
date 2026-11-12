# Hill et al. (2019) snow depth to SWE regression (The Cryosphere 13, 1767-1784), multivariable
# two-phase form with the published coefficients:
#   SWE = A h^a1 PPTWT^a2 TD^a3 DOY^a4 (1 - tanh(0.01 (DOY - 180)))/2
#       + B h^b1 PPTWT^b2 TD^b3 DOY^b4 (1 + tanh(0.01 (DOY - 180)))/2
#   (A, a1..a4) = (0.0533, 0.9480, 0.1701, -0.1314, 0.2922); (B, b1..b4) = (0.0481, 1.0395, 0.1699, -0.0461, 0.1804)
# h snow depth (mm), PPTWT December-February precipitation normal (mm), TD warmest-minus-coldest
# monthly mean temperature normal (degC), DOY day of water year (1 October = 1; dates before
# 30 September of the same calendar year get +365, as in the authors' calculator).
# PPTWT and TD: give winter_precip_mm and temperature_difference_c (the authors use ClimateNA
# 1981-2010 normals), or give lat and lon with the authors' ESRI ASCII grids as inputs pptwt_grid and
# td_grid (ppt_wt_final.txt, td_final.txt from communitysnowobs/snowdensity, registered as data);
# the value is the grid cell holding the site, as in their MATLAB function ('nearest').
# Inputs: file = daily CSV with a date column and snow depth (snow_depth[_m|_cm|_mm|_in], snwd, hs).
import numpy as np
import pandas as pd

p = inputs()
A = [0.0533, 0.9480, 0.1701, -0.1314, 0.2922]
B = [0.0481, 1.0395, 0.1699, -0.0461, 0.1804]
TO_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4}
d = pd.read_csv(p.get('file') or fail("input 'file' (daily snow depth) is missing"))
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None) or fail("input 'file' has no date column")
d[dc] = pd.to_datetime(d[dc].astype(str).str[:10], errors='coerce')
d = d.dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()
col, unit = p.get('snow_depth_column'), ''
if col:
    if col not in d.columns:
        fail(f"no column '{col}'")
    unit = next((u for u in TO_MM if col.lower().endswith('_' + u)), '')
else:
    for nme in ('snow_depth', 'snwd', 'hs', 'depth'):
        exact = [c for c in d.columns if c.lower() == nme]
        cand = [c for c in d.columns if c.lower().startswith(nme + '_') and c.lower()[len(nme) + 1:] in TO_MM]
        if exact:
            col = exact[0]
            break
        if len(cand) == 1:
            col, unit = cand[0], cand[0].lower()[len(nme) + 1:]
            break
if not col:
    fail(f"no snow depth column (columns: {', '.join(map(str, d.columns))}); give snow_depth_column")
# canonical snow depth is m: a column without a unit suffix is in m
h = pd.to_numeric(d[col], errors='coerce') * (TO_MM[unit] if unit else 1000.0)
neg = int((h < 0).sum())
h = h.clip(lower=0)

pptwt, td, clim = p.get('winter_precip_mm'), p.get('temperature_difference_c'), 'given'
if pptwt is None or td is None:
    if p.get('lat') is None or p.get('lon') is None:
        fail('give winter_precip_mm and temperature_difference_c, or lat and lon with the pptwt_grid and td_grid inputs')
    lat, lon = float(p['lat']), float(p['lon'])

    def cell(key):
        txt = p.get(key) or fail(f"give winter_precip_mm and temperature_difference_c, or the grid input '{key}' with lat and lon")
        with open(txt) as f:
            hd = {}
            for _ in range(6):
                k, v = f.readline().split()
                hd[k.lower()] = float(v)
            cs = hd['cellsize']
            top = hd['yllcorner'] + hd['nrows'] * cs
            r = int((top - lat) // cs)
            c = int((lon - hd['xllcorner']) // cs)
            if not (0 <= r < hd['nrows'] and 0 <= c < hd['ncols']):
                fail(f'{lat}, {lon} lies outside the Hill et al. grids (30-72 N, 168-60 W)')
            for _ in range(r):
                f.readline()
            v = float(f.readline().split()[c])
        if v == hd['nodata_value']:
            fail(f'no {key} value at {lat}, {lon}')
        return v

    pptwt, td, clim = cell('pptwt_grid'), cell('td_grid'), 'Hill et al. (2019) ClimateNA 1981-2010 grids, cell holding the site'
pptwt, td = float(pptwt), float(td)
idx = h.index
doy = np.asarray((idx - pd.to_datetime([f'{y}-09-30' for y in idx.year])).days, dtype=float)
doy[doy < 0] += 365   # as dfhill_swe_calculator.m (30 September is 0)
H = h.to_numpy(dtype=float)
w = np.tanh(0.01 * (doy - 180))
swe = (A[0] * H ** A[1] * pptwt ** A[2] * td ** A[3] * doy ** A[4] * (1 - w) / 2
       + B[0] * H ** B[1] * pptwt ** B[2] * td ** B[3] * doy ** B[4] * (1 + w) / 2)
res = pd.DataFrame({'snow_depth_m': H / 1000.0, 'doy_water_year': doy.astype(int), 'snow_water_equivalent_mm': np.round(swe, 2)}, index=idx)
res.index.name = 'date'
path = out('swe_from_depth.csv')
res.to_csv(path, date_format='%Y-%m-%d')
complete({'output_file': path, 'rows': len(res), 'column_used': col, 'winter_precip_mm': pptwt, 'temperature_difference_c': td,
          'climatology': clim, 'negative_depths_set_to_zero': neg, 'peak_swe_mm': float(np.nanmax(swe)) if np.isfinite(swe).any() else None,
          'model': 'Hill et al. (2019) multivariable two-phase regression'})
