import pandas as pd

inp = inputs()
surge = pd.read_csv(inp['file'])
flow = pd.read_csv(inp['other'])

surge['date'] = pd.to_datetime(surge['date'], utc=True).dt.strftime('%Y-%m-%d')
daily_surge = surge.groupby('date', as_index=False)['skew_surge_m'].max()

flow['date'] = pd.to_datetime(flow['date']).dt.strftime('%Y-%m-%d')
if 'flow_cfs' not in flow.columns:
    for c in ['discharge_cfs', 'value', 'flow']:
        if c in flow.columns:
            flow = flow.rename(columns={c: 'flow_cfs'})
            break

daily_flow = flow[['date', 'flow_cfs']].dropna().groupby('date', as_index=False)['flow_cfs'].mean()

merged = pd.merge(daily_surge, daily_flow, on='date', how=inp.get('how', 'inner')).dropna().sort_values('date')
out_path = out('pairs.csv')
merged.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'n_days': int(len(merged)),
    'start': str(merged['date'].iloc[0]) if len(merged) else None,
    'end': str(merged['date'].iloc[-1]) if len(merged) else None
})
