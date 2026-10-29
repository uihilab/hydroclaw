import pandas as pd
import numpy as np
import hatyan

inp = inputs()
wl = pd.read_csv(inp['file'])
pr = pd.read_csv(inp['prediction'])

wl['date'] = pd.to_datetime(wl['date'], utc=True).dt.tz_localize(None)
pr['date'] = pd.to_datetime(pr['date'], utc=True).dt.tz_localize(None)

wl = wl.dropna(subset=['water_level_m']).sort_values('date').drop_duplicates('date')
pr = pr.dropna(subset=['prediction_m']).sort_values('date').drop_duplicates('date')

ts_pred = pd.DataFrame({'values': pr['prediction_m'].values}, index=pd.DatetimeIndex(pr['date']))
try:
    hwlw = hatyan.calc_HWLW(ts=ts_pred)
    hw = hwlw[hwlw['HWLWcode'] == 1].copy()
    hw_times = pd.to_datetime(hw.index)
    hw_vals = hw['values'].values
except Exception:
    # Fallback local maxima separated by >= 6 hours on predicted astronomical tide
    vals = pr['prediction_m'].values
    dts = pr['date'].values
    peaks = []
    for i in range(2, len(vals) - 2):
        if vals[i] >= vals[i-1] and vals[i] >= vals[i+1] and vals[i] >= vals[i-2] and vals[i] >= vals[i+2]:
            peaks.append(i)
    hw_times = pd.to_datetime(dts[peaks])
    hw_vals = vals[peaks]

obs_times = wl['date'].values.astype('datetime64[s]').astype(np.int64)
obs_vals = wl['water_level_m'].values
hw_sec = hw_times.values.astype('datetime64[s]').astype(np.int64)

half_win = int(6.2103 * 3600)
left_idx = np.searchsorted(obs_times, hw_sec - half_win, side='left')
right_idx = np.searchsorted(obs_times, hw_sec + half_win, side='right')

rows = []
for t_hw, p_hw, li, ri in zip(hw_times, hw_vals, left_idx, right_idx):
    if ri > li and (ri - li) >= 4:
        max_obs = float(np.max(obs_vals[li:ri]))
        rows.append({
            'date': pd.Timestamp(t_hw).strftime('%Y-%m-%d %H:%M:%S'),
            'skew_surge_m': round(max_obs - float(p_hw), 4),
            'tidal_prediction_m': round(float(p_hw), 4)
        })

out_df = pd.DataFrame(rows)
out_path = out('skew_surge.csv')
out_df.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'n_cycles': int(len(out_df)),
    'max_skew_surge_m': float(out_df['skew_surge_m'].max()) if len(out_df) else None,
    'p99_skew_surge_m': float(out_df['skew_surge_m'].quantile(0.99)) if len(out_df) else None
})
