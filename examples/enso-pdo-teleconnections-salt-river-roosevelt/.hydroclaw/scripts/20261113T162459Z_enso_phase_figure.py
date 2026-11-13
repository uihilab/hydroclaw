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

d=pd.read_csv(p['file'])
need={'group','phase','composite','t','df','n_phase','n_neutral'}
if not need.issubset(d.columns): fail('Missing Welch composite columns')
if (d.t.abs()<1e-12).any(): fail('Cannot recover a standard error from a zero rounded t statistic')
d['se']=np.abs(d.composite/d.t)
d['ci_half']=stats.t.ppf(0.975,d.df)*d.se
d['ci95_low']=d.composite-d.ci_half
d['ci95_high']=d.composite+d.ci_half
d['month']=d.group.str[-2:].astype(int)
fig,axes=plt.subplots(1,2,figsize=(12,4.8),sharex=True,sharey=True)
for ax,key,name,color in zip(axes,['el_nino','la_nina'],['El Niño','La Niña'],[PALETTE['red_strong'],PALETTE['blue_main']]):
    a=d.loc[d.phase.eq(key)].sort_values('month')
    if len(a)!=12: fail('Expected every calendar month in each phase composite')
    mean_si=a.composite*0.028316846592
    half_si=a.ci_half*0.028316846592
    ax.errorbar(a.month,show(mean_si,'discharge'),yerr=show(half_si,'discharge'),fmt='o-',capsize=4,color=color,linewidth=1.5)
    ax.axhline(0,color='0.5',linewidth=0.8)
    ax.text(0.03,0.97,name,transform=ax.transAxes,ha='left',va='top')
    ax.set_xticks(range(1,13),list('JFMAMJJASOND'))
    ax.set_xlabel('Calendar month')
    ax.margins(x=0.06,y=0.25)
axes[0].set_ylabel(label('Phase minus neutral discharge','discharge'))
table=out('phase_composites_ci.csv')
d.to_csv(table,index=False)
fig.tight_layout()
path=out('enso_phase_composites.png')
finalize_figure(fig,path,formats=['png','pdf'])
caption='Calendar-month mean discharge anomalies during El Niño and La Niña minus neutral conditions. Pointwise 95% Welch-t confidence intervals are reconstructed from the recorded contrast, t statistic and degrees of freedom. Estimates use the existing untransformed discharge-anomaly results. Intervals assume independent years and are not corrected for multiple comparisons; persistent ENSO episodes can reduce independence. Sample counts and degrees of freedom accompany the figure in the CSV.'
with open(out('caption.txt'),'w',encoding='utf8') as f: f.write(caption)
complete({'output_file':path,'figure':path,'table_file':table,'caption':caption})
