# Snow and frozen-ground methods built on xclim (Bourgault et al. 2023). MODE (set per library
# entry) picks the method:
#   partition:<binary|brown|auer|dai_annual|dai_seasonal>  daily rain-snow partition of precipitation
#   fraction        snowfall fraction of precipitation per water year (partition summed)
#   ros:musselman2018 | ros:freudiger2014   rain-on-snow days from precipitation, temperature and SWE
#   metrics         water-year snowpack metrics (peak SWE and day, season start, end, length, max melt)
#   lag             days from peak SWE to the mean date of high flows per water year
#   constant_density  SWE from snow depth with one bulk density (Sturm et al. 2010 mean, 312 kg m-3)
#   freezing_index  air freezing (Jul-Jun) and thawing (calendar-year) indices in K d
# Inputs: file = daily CSV with a date column. Columns are found by variable id with an optional
# unit suffix (snow_water_equivalent_mm, precipitation_mm, air_temperature_c, snow_depth_m,
# discharge_cms) or by common station names (swe, wteq, prcp, tavg, snwd, flow); give
# <variable>_column to choose one. Units are converted from the suffix; a column without a
# unit suffix is taken in canonical units (mm, degC, m, m3 s-1). flow (lag only) may be a second
# file. Params: year_start_month (10), threshold_c (0), phase_method (binary), rain_threshold_mm,
# swe_threshold_mm, min_melt_fraction, density_kg_m3 (312), quantile (0.9), season_threshold_mm (4),
# season_window_days (14), min_coverage (0.9).
import numpy as np
import pandas as pd
import xarray as xr
import xclim.compute as xc

MODE = "ros:musselman2018"
p = inputs()
MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
ALIASES = {
    'snow_water_equivalent': ['swe', 'wteq', 'snw'],
    'precipitation': ['precip', 'prcp', 'ppt', 'pr'],
    'air_temperature': ['tavg', 'tmean', 'tas', 'temperature', 'temp'],
    'snow_depth': ['snwd', 'hs', 'snd', 'depth'],
    'discharge': ['flow', 'streamflow', 'q'],
}
LENGTH_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4, 'inches': 25.4}
LENGTH_M = {k: v / 1000.0 for k, v in LENGTH_MM.items()}
FLOW = {'cms': 1.0, 'm3s': 1.0, 'm3_s': 1.0, 'cfs': 0.028316846592}
UNITS = {'snow_water_equivalent': LENGTH_MM, 'precipitation': LENGTH_MM, 'snow_depth': LENGTH_M, 'discharge': FLOW}
TEMP_UNITS = {'c', 'degc', 'f', 'degf', 'k'}


def table(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing; this method reads it")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    d[dc] = pd.to_datetime(d[dc].astype(str).str[:10], errors='coerce')
    return d.dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()


def column(d, var, key='file'):
    """The column holding var, converted to canonical units, on a complete daily index."""
    names = [var] + ALIASES.get(var, [])
    known = set(UNITS.get(var, {})) | (TEMP_UNITS if var == 'air_temperature' else set())
    cols = [str(c) for c in d.columns]
    pick, unit = None, ''
    given = p.get(f'{var}_column')
    if given:
        if given not in cols:
            fail(f"input '{key}' has no column '{given}'")
        pick = given
        unit = next((given.lower()[len(n) + 1:] for n in names if given.lower().startswith(n + '_') and given.lower()[len(n) + 1:] in known), '')
    else:
        for n in names:
            exact = [c for c in cols if c.lower() == n]
            if exact:
                pick = exact[0]
                break
            suff = [c for c in cols if c.lower().startswith(n + '_') and c.lower()[len(n) + 1:] in known]
            if len(suff) == 1:
                pick, unit = suff[0], suff[0].lower()[len(n) + 1:]
                break
    if pick is None:
        fail(f"input '{key}' has no {var} column (columns: {', '.join(cols)}); give {var}_column")
    v = pd.to_numeric(d[pick], errors='coerce')
    if var == 'air_temperature':
        if unit in ('f', 'degf'):
            v = (v - 32) * 5 / 9
        elif unit == 'k':
            v = v - 273.15
    elif unit:
        v = v * UNITS[var][unit]
    return v.asfreq('D'), pick


def da(s, units):
    return xr.DataArray(s.to_numpy(dtype=float), coords={'time': s.index.values}, dims='time', attrs={'units': units})


def wy_freq():
    m = int(p.get('year_start_month') or 10)
    return f'YS-{MON[m - 1]}', m


def series_of(arr, name):
    if isinstance(arr, xr.Dataset):     # xclim indicators can return a Dataset holding the one index
        arr = arr[list(arr.data_vars)[0]]
    s = arr.to_series()
    s.index = pd.to_datetime(s.index)
    return s.rename(name)


def water_years(index, m):
    return [t.year + (1 if m > 1 else 0) for t in index]


def partition(pr, tas, method):
    kw = {} if method.startswith('dai') else {'thresh': f"{float(p.get('threshold_c') or 0)} degC"}
    P, T = da(pr, 'mm/d'), da(tas, 'degC')
    snow = series_of(xc.snowfall_approximation(P, T, method=method, **kw), 'snowfall_mm')
    rain = series_of(xc.rain_approximation(P, T, method=method, **kw), 'rainfall_mm')
    return snow, rain, kw.get('thresh', 'not used (Dai 2008 curve)')


d = table('file')
kind, _, sub = str(MODE).partition(':')
min_cov = float(p.get('min_coverage') or 0.9)

if kind == 'partition':
    pr, pc = column(d, 'precipitation')
    tas, tc = column(d, 'air_temperature')
    snow, rain, thresh = partition(pr, tas, sub)
    res = pd.DataFrame({'precipitation_mm': pr, 'air_temperature_c': tas, 'snowfall_mm': snow, 'rainfall_mm': rain})
    res.index.name = 'date'
    path = out('precipitation_phase.csv')
    res.round(3).to_csv(path, date_format='%Y-%m-%d')
    ok = res.dropna()
    complete({'output_file': path, 'rows': len(res), 'method': sub, 'threshold': thresh, 'columns_used': [pc, tc],
              'snowfall_total_mm': round(float(ok.snowfall_mm.sum()), 1), 'rainfall_total_mm': round(float(ok.rainfall_mm.sum()), 1),
              'function': 'xclim.compute.snowfall_approximation, xclim.compute.rain_approximation'})

if kind == 'fraction':
    pr, pc = column(d, 'precipitation')
    tas, tc = column(d, 'air_temperature')
    method = p.get('phase_method') or 'binary'
    snow, rain, thresh = partition(pr, tas, method)
    freq, m = wy_freq()
    both = pd.concat([pr.rename('p'), snow.rename('s')], axis=1)
    both = both[both.p.notna() & both.s.notna()]
    tot = both.resample(freq).sum()
    cov = (pr.notna() & tas.notna()).resample(freq).mean().reindex(tot.index)
    frac = (tot.s / tot.p.replace(0, np.nan)).where(cov >= min_cov)
    res = pd.DataFrame({'precipitation_mm': tot.p, 'snowfall_mm': tot.s, 'snowfall_fraction': frac, 'coverage': cov})
    res.index = water_years(res.index, m)
    res.index.name = 'water_year'
    path = out('snowfall_fraction.csv')
    res.round(4).to_csv(path)
    complete({'output_file': path, 'rows': len(res), 'phase_method': method, 'threshold': thresh, 'year_start_month': m,
              'mean_snowfall_fraction': round(float(frac.mean()), 3) if frac.notna().any() else None,
              'years_dropped_for_coverage': int(frac.isna().sum()), 'function': 'xclim.compute.snowfall_approximation'})

if kind == 'ros':
    pr, pc = column(d, 'precipitation')
    tas, tc = column(d, 'air_temperature')
    swe, sc = column(d, 'snow_water_equivalent')
    method = p.get('phase_method') or 'binary'
    _, rain, thresh = partition(pr, tas, method)
    defaults = {'musselman2018': (10.0, 10.0, 0.2), 'freudiger2014': (3.0, 10.0, 0.2)}
    if sub not in defaults:
        fail(f'unknown rain-on-snow criterion {sub}')
    r0, s0, f0 = defaults[sub]
    rmin = float(p['rain_threshold_mm']) if p.get('rain_threshold_mm') is not None else r0
    smin = float(p['swe_threshold_mm']) if p.get('swe_threshold_mm') is not None else s0
    fmin = float(p['min_melt_fraction']) if p.get('min_melt_fraction') is not None else f0
    prev = swe.shift(1)
    melt = (prev - swe).clip(lower=0)
    ros = (rain >= rmin) & (prev >= smin)
    if fmin is not None:
        ros &= (melt / (rain + melt)) >= fmin
    ok = rain.notna() & prev.notna() & swe.notna()
    ev = pd.DataFrame({'rainfall_mm': rain, 'snow_water_equivalent_mm': prev, 'swe_loss_mm': melt, 'air_temperature_c': tas})[ros & ok]
    ev.index.name = 'date'
    path = out('rain_on_snow_days.csv')
    ev.round(2).to_csv(path, date_format='%Y-%m-%d')
    freq, m = wy_freq()
    cnt = pd.DataFrame({'count': (ros & ok).astype(int).resample(freq).sum(), 'days_with_data': ok.astype(int).resample(freq).sum()})
    cnt.index = water_years(cnt.index, m)
    cnt.index.name = 'water_year'
    cpath = out('rain_on_snow_counts.csv')
    cnt.to_csv(cpath)
    complete({'output_file': path, 'outputs': {'counts': cpath}, 'criterion': sub, 'rain_threshold_mm': rmin, 'swe_threshold_mm': smin,
              'min_melt_fraction': fmin, 'phase_method': method, 'threshold': thresh, 'ros_days': int(len(ev)),
              'swe_on': 'previous day', 'melt': 'daily SWE loss (previous day minus today, floored at 0)',
              'function': 'xclim.compute.rain_approximation'})

if kind == 'metrics':
    swe, sc = column(d, 'snow_water_equivalent')
    freq, m = wy_freq()
    S = da(swe, 'kg m-2')
    th = float(p.get('season_threshold_mm') or 4)
    free = float(p.get('snow_free_threshold_mm') or 0)
    win = int(p.get('season_window_days') or 14)
    kw = {'thresh': f'{th} kg m-2', 'window': win, 'freq': freq}
    extra = {
        'season_start_calendar_doy': xc.snw_season_start(S, **kw),
        'season_end_calendar_doy': xc.snw_season_end(S, **kw),
        'season_length_days': xc.snw_season_length(S, **kw),
        'max_3day_melt_mm': xc.snow_melt_we_max(S, window=3, freq=freq),
    }
    peak = series_of(xc.snw_max(S, freq=freq), 'peak_swe_mm')
    rows = []
    for start in peak.index:
        y0 = pd.Timestamp(start)
        y1 = y0 + pd.DateOffset(years=1) - pd.Timedelta(days=1)
        w = swe.loc[y0:y1]
        r = {'date': y1, 'water_year': y1.year, 'peak_swe_mm': np.nan, 'peak_date': None, 'peak_doy': np.nan,
             'melt_out_date': None, 'melt_out_doy': np.nan, 'melt_rate_mm_day': np.nan, 'coverage': float(w.notna().mean()) if len(w) else 0.0}
        if r['coverage'] >= min_cov and w.notna().any() and w.max() > free:
            tp = w.idxmax()   # first day of the water-year maximum
            r.update(peak_swe_mm=float(w.max()), peak_date=tp.strftime('%Y-%m-%d'), peak_doy=(tp - y0).days + 1)
            after = w.loc[tp:]
            gone = after[after <= free]
            if len(gone):
                to = gone.index[0]
                days = (to - tp).days
                r.update(melt_out_date=to.strftime('%Y-%m-%d'), melt_out_doy=(to - y0).days + 1,
                         melt_rate_mm_day=(r['peak_swe_mm'] - float(w.loc[to])) / days if days > 0 else np.nan)
        rows.append(r)
    res = pd.DataFrame(rows)
    for k, v in extra.items():
        s = series_of(v, k)
        res[k] = s.reindex(peak.index).to_numpy()
    res.loc[res.coverage < min_cov, list(extra)] = np.nan
    path = out('snowpack_metrics.csv')
    res.round(2).to_csv(path, index=False, date_format='%Y-%m-%d')
    complete({'output_file': path, 'rows': len(res), 'column_used': sc, 'snow_free_threshold_mm': free, 'season_threshold_kg_m2': th,
              'season_window_days': win, 'year_start_month': m,
              'doy': 'peak_doy and melt_out_doy are days of the water year (1 = first day); season_*_calendar_doy are xclim calendar days',
              'melt_rate': 'peak SWE minus SWE on the melt-out day, over the days between them (dates, not day numbers)',
              'years_dropped_for_coverage': int((res.coverage < min_cov).sum()),
              'function': 'xclim.compute.snw_max, snw_season_start, snw_season_end, snw_season_length, snow_melt_we_max'})

if kind == 'lag':
    swe, sc = column(d, 'snow_water_equivalent')
    fd = table('flow') if p.get('flow') else d
    q, qc = column(fd, 'discharge', 'flow' if p.get('flow') else 'file')
    start, end = max(swe.index[0], q.index[0]), min(swe.index[-1], q.index[-1])
    if (end - start).days < 365:
        fail('SWE and discharge share less than a year of dates')
    swe, q = swe.loc[start:end], q.loc[start:end]
    freq, m = wy_freq()
    qq = float(p.get('quantile') or 0.9)
    lag = xc.lag_snowpack_flow_peaks(da(swe, 'kg m-2'), da(q, 'm3 s-1'), freq=freq, q=qq)
    res = series_of(lag, 'lag_days').to_frame()
    res.index = water_years(res.index, m)
    res.index.name = 'water_year'
    path = out('snowpack_flow_lag.csv')
    res.round(1).to_csv(path)
    complete({'output_file': path, 'rows': len(res), 'quantile': qq, 'median_lag_days': float(res.lag_days.median()),
              'columns_used': [sc, qc], 'function': 'xclim.compute.lag_snowpack_flow_peaks'})

if kind == 'constant_density':
    snd, c = column(d, 'snow_depth')
    rho = float(p.get('density_kg_m3') or 312)
    swe = series_of(xc.snd_to_snw(da(snd, 'm'), const=f'{rho} kg m-3', out_units='kg m-2'), 'snow_water_equivalent_mm')
    res = pd.DataFrame({'snow_depth_m': snd, 'snow_water_equivalent_mm': swe})
    res.index.name = 'date'
    path = out('swe_from_depth.csv')
    res.round(2).to_csv(path, date_format='%Y-%m-%d')
    complete({'output_file': path, 'rows': len(res), 'density_kg_m3': rho, 'column_used': c, 'function': 'xclim.compute.snd_to_snw'})

if kind == 'freezing_index':
    import xclim.indicators.atmos as atmos
    tas, tc = column(d, 'air_temperature')
    th = f"{float(p.get('threshold_c') or 0)} degC"
    T = da(tas, 'degC')
    T.attrs['standard_name'] = 'air_temperature'
    fi = series_of(atmos.freezing_degree_days(tas=T, thresh=th, freq='YS-JUL'), 'freezing_index_K_d')
    ti = series_of(atmos.thawing_degree_days(tas=T, thresh=th, freq='YS'), 'thawing_index_K_d')
    fi.index = [f'{t.year}-{t.year + 1}' for t in fi.index]
    ti.index = [str(t.year) for t in ti.index]
    fpath, tpath = out('freezing_index.csv'), out('thawing_index.csv')
    fi.to_frame().rename_axis('freezing_season').round(1).to_csv(fpath)
    ti.to_frame().rename_axis('year').round(1).to_csv(tpath)
    complete({'output_file': fpath, 'outputs': {'thawing': tpath}, 'threshold': th, 'column_used': tc,
              'missing_values': 'a season or year with any missing day is NaN (xclim missing-value check)',
              'function': 'xclim.indicators.atmos.freezing_degree_days, thawing_degree_days'})

fail(f'unknown mode {MODE}')
