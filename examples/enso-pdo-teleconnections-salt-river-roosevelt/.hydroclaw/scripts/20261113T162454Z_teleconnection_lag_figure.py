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

fig, axes = plt.subplots(1, 3, figsize=(12, 4.2), sharex=True, sharey=True)
tables=[]
for ax, key, name in zip(axes, ['flow_oni','flow_pdo','precip_oni'], ['ONI / discharge','PDO / discharge','ONI / precipitation']):
    d = pd.read_csv(p[key]).sort_values('lag_months')
    if not {'r','n_eff','lag_months','p_eff'}.issubset(d.columns): fail('Missing correlation uncertainty columns')
    if (d.n_eff <= 3).any(): fail('Effective sample size too short for Fisher confidence interval')
    z = np.arctanh(d.r.clip(-0.999999,0.999999))
    delta = stats.norm.ppf(0.975)/np.sqrt(d.n_eff-3)
    d['ci95_low'] = np.tanh(z-delta)
    d['ci95_high'] = np.tanh(z+delta)
    d['comparison']=name
    ax.errorbar(d.lag_months,d.r,yerr=np.vstack([d.r-d.ci95_low,d.ci95_high-d.r]),fmt='o-',capsize=4,color=PALETTE['blue_main'],linewidth=1.5)
    ax.axhline(0,color='0.5',linewidth=0.8)
    ax.text(0.03,0.97,name,transform=ax.transAxes,ha='left',va='top',fontsize=10)
    ax.set_xlabel('Climate-index lead (months)')
    ax.set_xticks(d.lag_months)
    ax.margins(x=0.12,y=0.25)
    tables.append(d)
axes[0].set_ylabel('Pearson correlation, r (dimensionless)')
table=out('lag_correlations_ci.csv')
pd.concat(tables,ignore_index=True).to_csv(table,index=False)
fig.tight_layout()
path=out('teleconnection_lags.png')
finalize_figure(fig,path,formats=['png','pdf'])
caption = 'Monthly anomaly correlations with climate indices; positive lags mean the index leads the hydrologic response. Error bars are approximate pointwise 95% Fisher-z intervals using the recorded effective sample size. They are not simultaneous confidence intervals or forecast skill estimates.'
with open(out('caption.txt'),'w',encoding='utf8') as f: f.write(caption)
complete({'output_file':path,'figure':path,'table_file':table,'caption':caption})
