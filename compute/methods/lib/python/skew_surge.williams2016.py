import pandas as pd
import numpy as np
import hatyan
p=inputs()
obs=pd.read_csv(p['file'],parse_dates=['date']).set_index('date')['water_level_m'].sort_index()
pred=pd.read_csv(p['prediction'],parse_dates=['date']).set_index('date')['prediction_m'].sort_index()
# No interpolation across gaps; each prediction segment is analysed separately.
segments=pred.to_frame('values')
segments['group']=segments.index.to_series().diff().gt(pd.Timedelta(hours=1)).cumsum().to_numpy()
rows=[]
for _,g in segments.groupby('group'):
    ts=g[['values']].dropna()
    if len(ts)<72: continue
    ext=hatyan.calc_HWLW(ts)
    lows=ext.index[ext['HWLWcode']==2]
    highs=ext.loc[ext['HWLWcode']==1]
    for t,h in highs.iterrows():
        before=lows[lows<t]; after=lows[lows>t]
        if len(before)==0 or len(after)==0: continue
        left=before[-1]; right=after[0]
        expected=pd.date_range(left,right,freq='h')
        o=obs.reindex(expected)
        good=o.notna().mean()>=0.9
        if good and o.notna().any():
            maximum=o.max(); peak=o.idxmax()
            skew=float(maximum-h['values'])
        else: skew=np.nan; peak=pd.NaT
        rows.append({'date':t,'skew_surge_m':skew,'tidal_prediction_m':h['values'],'observed_peak_date':peak,'cycle_start':left,'cycle_end':right,'coverage':o.notna().mean()})
df=pd.DataFrame(rows)
if df.empty: fail('No complete tidal cycles detected; inspect tidal regime and record')
path=out('skew_surge.csv'); df.to_csv(path,index=False)
complete({'output_file':str(path),'cycles':len(df),'valid_cycles':int(df.skew_surge_m.notna().sum()),'definition':'Maximum observed level minus predicted high water between bracketing predicted low waters; 90% hourly coverage required'})