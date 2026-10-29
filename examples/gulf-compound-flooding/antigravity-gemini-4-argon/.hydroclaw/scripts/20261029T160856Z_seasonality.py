import pandas as pd
import numpy as np

inp = inputs()
df = pd.read_csv(inp['file'])
df['dt'] = pd.to_datetime(df['date'])
df['month'] = df['dt'].dt.month
df['doy'] = df['dt'].dt.dayofyear

thresholds = inp.get('thresholds', [0.95])
q = float(thresholds[0]) if isinstance(thresholds, (list, tuple)) else float(thresholds)

s_thr = df['skew_surge_m'].quantile(q)
f_thr = df['flow_cfs'].quantile(q)

df['is_surge'] = df['skew_surge_m'] > s_thr
df['is_flow'] = df['flow_cfs'] > f_thr
df['is_comp'] = df['is_surge'] & df['is_flow']

grp = df.groupby('month').agg(
    surge_days=('is_surge', 'sum'),
    flow_days=('is_flow', 'sum'),
    compound_days=('is_comp', 'sum')
).reindex(range(1, 13), fill_value=0).reset_index()

for col in ['surge_days', 'flow_days', 'compound_days']:
    grp[col] = grp[col].astype(int)

def circ_stats(sub):
    if len(sub) == 0:
        return None, None
    theta = 2.0 * np.pi * sub['doy'].values / 365.25
    C = np.mean(np.cos(theta))
    S = np.mean(np.sin(theta))
    R = float(np.hypot(C, S))
    mean_angle = float(np.arctan2(S, C))
    if mean_angle < 0:
        mean_angle += 2.0 * np.pi
    mean_doy = float(mean_angle * 365.25 / (2.0 * np.pi))
    return round(mean_doy, 1), round(R, 4)

s_doy, s_r = circ_stats(df[df['is_surge']])
f_doy, f_r = circ_stats(df[df['is_flow']])
c_doy, c_r = circ_stats(df[df['is_comp']])

out_path = out('seasonality.csv')
grp.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'surge_mean_doy': s_doy,
    'surge_concentration_r': s_r,
    'flow_mean_doy': f_doy,
    'flow_concentration_r': f_r,
    'compound_mean_doy': c_doy,
    'compound_concentration_r': c_r,
    'peak_compound_month': int(grp.loc[grp['compound_days'].idxmax(), 'month'])
})
