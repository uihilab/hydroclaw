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

levels=load_group('files');annual=load_group('annual_max')
if set(levels)!=set(annual): fail('Mismatched questions')
fig,axs=plt.subplots(1,len(levels),figsize=(13,4.5),sharex=True,sharey=True,squeeze=False)
for ax,(q,(place,d,source)) in zip(axs[0],levels.items()):
    d=d.sort_values('return_period_years')
    ax.plot(d.return_period_years,show(d.return_level_m,'water_level'),color=blue,marker='o',label='GEV estimate')
    ax.fill_between(d.return_period_years,show(d.ci_low_m,'water_level'),show(d.ci_high_m,'water_level'),color=blue,alpha=.2,label='95% interval')
    a=annual[q][1].dropna(subset=['skew_surge_m']).sort_values('skew_surge_m',ascending=False)
    n=len(a)
    ax.scatter((n+1)/np.arange(1,n+1),show(a.skew_surge_m,'water_level'),s=14,color=red,label='Annual maxima')
    ax.axvline(n,color='0.5',linestyle=':',label='Usable record length')
    ax.set_xscale('log');ax.set_xlabel('Return period (years)')
    ax.set_ylabel(label('Skew surge','water_level'))
    ax.text(.04,.96,place,transform=ax.transAxes,va='top')
axs[0,0].legend(loc='upper left',bbox_to_anchor=(0,-.22),ncol=2,fontsize=8)
fig.subplots_adjust(bottom=.30,wspace=.12)
save(fig,'surge_return_levels')
table=export(levels,'surge_return_levels');export(annual,'annual_surge_maxima')
finish(table,'Stationary GEV surge return levels and 95% parametric bootstrap percentile intervals; observed annual maxima use Weibull plotting positions. Dotted lines mark usable record lengths; longer return periods are extrapolations. NOAA CO-OPS, study period 1990–2023. Heights use study reporting units.')
