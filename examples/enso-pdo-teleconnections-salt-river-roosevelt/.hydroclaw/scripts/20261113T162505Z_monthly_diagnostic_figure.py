import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from scipy import stats
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
apply_publication_style(font_size=11)
p = inputs()
import os
os.environ['SKILL_PARAM_DISPLAY_UNITS'] = p.get('display_units', 'us')

flow=pd.read_csv(p['flow'],parse_dates=['date']).set_index('date').asfreq('MS')
precip=pd.read_csv(p['precip'],parse_dates=['date']).set_index('date').asfreq('MS')
if 'flow_cfs' not in flow or 'precip_mm' not in precip: fail('Expected recorded discharge and precipitation columns')
q=flow.flow_cfs*0.028316846592
rain=precip.precip_mm
fig,axes=plt.subplots(2,2,figsize=(12,7.5))
axes[0,0].plot(flow.index,show(q,'discharge'),color=PALETTE['blue_main'],linewidth=0.8)
axes[0,0].set_ylabel(label('Monthly mean discharge','discharge'))
axes[0,0].set_xlabel('Year')
axes[1,0].plot(precip.index,show(rain,'depth'),color=PALETTE['blue_main'],linewidth=0.8)
axes[1,0].set_ylabel(label('Monthly precipitation total','depth'))
axes[1,0].set_xlabel('Year')
rows=[]
for ax,s,quantity,name in [(axes[0,1],q,'discharge','Monthly mean discharge'),(axes[1,1],rain,'depth','Monthly precipitation total')]:
    month=[show(s.loc[s.index.month==m].dropna().to_numpy(),quantity) for m in range(1,13)]
    ax.boxplot(month,positions=np.arange(1,13),showfliers=True,flierprops={'marker':'.','markersize':3},medianprops={'color':PALETTE['red_strong']})
    ax.set_xticks(range(1,13),list('JFMAMJJASOND'))
    ax.set_xlabel('Calendar month')
    ax.set_ylabel(label(name,quantity))
    ax.margins(y=0.12)
for ax in axes.flat:
    ax.margins(y=0.15)
fig.tight_layout()
path=out('monthly_records_and_seasonality.png')
finalize_figure(fig,path,formats=['png','pdf'])
caption='Monthly records and calendar-month distributions of USGS daily-mean discharge aggregated to monthly means and ERA5-based Open-Meteo precipitation at the gage location aggregated to monthly totals. Boxplots show medians, interquartile ranges, 1.5-IQR whiskers and all outliers. Precipitation represents the reanalysis cell at the gage location. Missing months break the time series.'
with open(out('caption.txt'),'w',encoding='utf8') as f: f.write(caption)
complete({'output_file':path,'figure':path,'caption':caption})
