import json
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
p=inputs()
apply_publication_style()
def load_group(key):
    records=p[key]
    if not isinstance(records,list) or not records:
        fail('Expected cross-question records for '+key)
    result={}
    for r in records:
        q=r['question']
        matches=[d for d in p['domains'] if str(d.get('station')) in [str(v) for v in r['places']]]
        if len(matches)!=1: fail('Cannot identify estuary for '+q)
        result[q]=(matches[0]['name'],pd.read_csv(r['value']),r['value'])
    if len(result)<2: fail('Synthesis requires multiple estuaries')
    return result
def export(group,name):
    frames=[]
    for q,(place,d,source) in group.items():
        t=d.copy();t.insert(0,'estuary',place);t.insert(0,'question',q);t['source_file']=source;frames.append(t)
    path=out(name+'.csv');pd.concat(frames,ignore_index=True).to_csv(path,index=False)
    return str(path)
figures=[]
def save(fig,name):
    finalize_figure(fig,out(name))
    plt.close(fig)
    figures.append(str(out(name+'.png')))
def finish(table,caption,extra=None):
    path=out('captions.json')
    with open(path,'w') as f: json.dump({'figures':figures,'caption':caption},f,indent=2)
    result={'output_file':table,'figures':figures,'caption_file':str(path)}
    if extra: result.update(extra)
    complete(result)
blue=PALETTE['blue_main']
red=PALETTE['red_strong']

lags=load_group('lags');monthly=load_group('monthly');circular=load_group('circular')
if set(lags)!=set(monthly) or set(lags)!=set(circular): fail('Mismatched questions')
fig,axs=plt.subplots(1,len(lags),figsize=(13,5.6),sharex=True,sharey=True,squeeze=False)
for ax,(q,(place,d,source)) in zip(axs[0],lags.items()):
    d=d.sort_values('lag_days')
    ax.plot(d.lag_days,d.r,color=blue)
    ax.fill_between(d.lag_days,d.ci_low,d.ci_high,color=blue,alpha=.2)
    ax.axhline(0,color='0.5',linewidth=.7);ax.axvline(0,color='0.5',linewidth=.7)
    ax.set_xlabel('Discharge lag after surge (days)');ax.set_ylabel('Pearson correlation\n(dimensionless)')
    ax.text(.04,.96,place,transform=ax.transAxes,va='top')
save(fig,'lag_correlations')
fig,axs=plt.subplots(1,len(monthly),figsize=(13,5.6),sharex=True,sharey=True,squeeze=False)
for ax,(q,(place,d,source)) in zip(axs[0],monthly.items()):
    d=d.sort_values('month')
    for key,color,style,name in [('surge',blue,'-','Surge'),('flow',red,'--','Discharge'),('compound','0.3',':','Both')]:
        ax.plot(d.month,d[key+'_fraction'],color=color,linestyle=style,marker='o',markersize=3,label=name)
    ax.set_xlabel('Calendar month (number)');ax.set_ylabel('Exceedance-day fraction\n(dimensionless)')
    ax.set_xticks([1,3,5,7,9,11]);ax.text(.04,.96,place,transform=ax.transAxes,va='top')
axs[0,0].legend(loc='upper left',bbox_to_anchor=(0,-.2),ncol=3,fontsize=8)
fig.subplots_adjust(bottom=.27)
save(fig,'monthly_exceedance_fractions')
fig,axs=plt.subplots(1,len(circular),figsize=(13,5.6),sharex=True,sharey=True,squeeze=False)
kinds=['surge','flow','compound']
for ax,(q,(place,d,source)) in zip(axs[0],circular.items()):
    d=d.set_index('kind').reindex(kinds)
    for i,(_,r) in enumerate(d.iterrows()):
        if not np.isfinite(r.get('concentration',np.nan)): continue
        ax.vlines(i,r.concentration_low,r.concentration_high,color=blue)
        ax.scatter(i,r.concentration,color=blue,s=25)
    ax.set_xticks(range(3),['Surge','Discharge','Both'])
    ax.set_xlabel('Exceedance category');ax.set_ylabel('Circular concentration\n(dimensionless)')
    ax.text(.04,.96,place,transform=ax.transAxes,va='top')
save(fig,'seasonal_concentration')
table=export(lags,'lag_correlations');export(monthly,'monthly_occurrence');export(circular,'circular_seasonality')
finish(table,'Lag correlations show saved 95% intervals from 500 moving-block bootstrap replicates of 30 paired days; positive lag means discharge follows surge. Monthly fractions use observed paired days in each month and local 95th-percentile thresholds; these descriptive fractions have no uncertainty bands. Circular concentration shows saved 95% calendar-year bootstrap intervals; phase estimates and their wrapped offsets are retained in the accompanying circular-seasonality table. NOAA CO-OPS and USGS, 1990–2023; USGS daily dates do not resolve subdaily timing.')
