import pandas as pd
p=inputs()
s=pd.read_csv(p['file'],parse_dates=['date']).set_index('date').skew_surge_m.resample('D').max()
q=pd.read_csv(p['other'])
q['date']=pd.to_datetime(q.date,utc=True).dt.tz_localize(None).dt.normalize()
if 'flow_cfs' not in q: fail('USGS output must provide flow_cfs; inspect schema and units')
q['flow_cfs']=pd.to_numeric(q.flow_cfs,errors='coerce')
q.loc[q.flow_cfs<0,'flow_cfs']=float('nan')
d=pd.merge(s.rename('skew_surge_m').reset_index(),q[['date','flow_cfs']],on='date',how='inner',validate='one_to_one').dropna()
# Canonical SI field retained alongside the recipe-required legacy discharge column.
d['discharge_m3s']=d.flow_cfs*0.028316846592
path=out('daily_pairs.csv');d.to_csv(path,index=False)
d[['skew_surge_m','discharge_m3s']].describe().to_csv(out('distributions.csv'))
d[['skew_surge_m','discharge_m3s']].corr(method='spearman').to_csv(out('correlation.csv'))
from hydro_style import apply_publication_style,finalize_figure,PALETTE,show,label
import matplotlib.pyplot as plt
apply_publication_style()
fig,axs=plt.subplots(2,1,figsize=(10,6),sharex=True)
axs[0].plot(d.date,show(d.skew_surge_m,'water_level'),linewidth=.45,color=PALETTE['blue_main'])
axs[0].set_ylabel(label('Skew surge','water_level'))
axs[1].plot(d.date,show(d.discharge_m3s,'discharge'),linewidth=.45,color=PALETTE['blue_main'])
axs[1].set_ylabel(label('Discharge','discharge'));axs[1].set_xlabel('Date (UTC)')
finalize_figure(fig,out('daily_timeseries'))
fig,ax=plt.subplots(figsize=(6,5))
ax.scatter(show(d.skew_surge_m,'water_level'),show(d.discharge_m3s,'discharge'),s=2,alpha=.3)
ax.set_xlabel(label('Skew surge','water_level'));ax.set_ylabel(label('Discharge','discharge'))
finalize_figure(fig,out('joint_observations'))
complete({'output_file':str(path),'paired_days':len(d),'time_basis':'UTC surge dates; USGS daily mean indexed by published date; subdaily timing unresolved'})