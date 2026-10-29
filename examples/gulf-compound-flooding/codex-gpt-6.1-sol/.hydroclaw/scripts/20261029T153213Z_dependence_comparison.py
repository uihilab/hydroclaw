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

pairs=load_group('pairs');joint=load_group('joint')
if set(pairs)!=set(joint): fail('Mismatched questions')
fig,axs=plt.subplots(1,len(pairs),figsize=(13,4.5),sharex=True,sharey=True,squeeze=False)
for ax,(q,(place,d,source)) in zip(axs[0],pairs.items()):
    ax.scatter(show(d.skew_surge_m,'water_level'),show(d.discharge_m3s,'discharge'),s=3,alpha=.2,color=blue,rasterized=True)
    ax.set_xlabel(label('Daily maximum skew surge','water_level'));ax.set_ylabel(label('Daily mean discharge','discharge'))
    ax.text(.04,.96,place,transform=ax.transAxes,va='top')
save(fig,'daily_joint_observations')
fig,axs=plt.subplots(2,len(joint),figsize=(13,7),sharex=True,sharey='row',squeeze=False)
for j,(q,(place,d,source)) in enumerate(joint.items()):
    d=d.sort_values('marginal_return_period_years')
    for i,kind in enumerate(['AND','OR']):
        ax=axs[i,j];x=d.marginal_return_period_years
        ax.plot(x,d[kind+'_years'],marker='o',color=blue)
        ax.fill_between(x,d[kind+'_low'],d[kind+'_high'],color=blue,alpha=.2)
        ax.set_xscale('log');ax.set_yscale('log')
        ax.set_xlabel('Marginal return period (years)');ax.set_ylabel(kind+' return period (years)')
        ax.text(.04,.96,place,transform=ax.transAxes,va='top')
save(fig,'annual_joint_return_periods')
table=export(joint,'annual_joint_return_periods')
finish(table,'Daily surge–discharge pairs are observed values without fitted uncertainty. Annual AND/OR co-exceedance return periods compare componentwise annual maxima, with saved 95% copula bootstrap percentile intervals; they do not measure same-day compound events. NOAA CO-OPS and USGS, 1990–2023. Daily plots share surge and discharge axes across estuaries. Saved tail-dependence curves are excluded because labelled estimates fall outside labelled confidence limits.',{'tail_dependence_status':'Excluded pending upstream output-column audit'})
