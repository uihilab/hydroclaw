import pandas as pd
import numpy as np

inp = inputs()
df = pd.read_csv(inp['file'])
df['date'] = pd.to_datetime(df['date'], utc=True)
df = df.dropna(subset=['skew_surge_m']).sort_values('date')
if df.empty:
    fail('Empty skew surge input')

min_cov = float(inp.get('min_coverage', 0.9))
df['year'] = df['date'].dt.year

# Expected semidiurnal tidal cycles per year (~705.8), or estimate from median cycle interval
diffs = df['date'].diff().dt.total_seconds().dropna()
median_dt = float(np.median(diffs)) if len(diffs) > 0 else 12.4206 * 3600.0
if median_dt <= 0:
    median_dt = 12.4206 * 3600.0

rows = []
for yr, grp in df.groupby('year'):
    days_in_yr = 366 if (yr % 4 == 0 and (yr % 100 != 0 or yr % 400 == 0)) else 365
    expected_cycles = (days_in_yr * 86400.0) / median_dt
    cov = min(1.0, len(grp) / expected_cycles)
    if cov >= min_cov:
        idx = grp['skew_surge_m'].idxmax()
        best = grp.loc[idx]
        rows.append({
            'year': int(yr),
            'date': best['date'].strftime('%Y-%m-%d %H:%M:%S'),
            'skew_surge_m': float(best['skew_surge_m']),
            'coverage': round(float(cov), 4)
        })

res = pd.DataFrame(rows)
out_path = out('annual_max.csv')
res.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'n_years': int(len(res)),
    'max_skew_surge_m': float(res['skew_surge_m'].max()) if len(res) else None,
    'max_year': int(res.loc[res['skew_surge_m'].idxmax(), 'year']) if len(res) else None
})
