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

events=load_group('events')
fig,axs=plt.subplots(len(events),1,figsize=(12,8),sharex=True,sharey=True,squeeze=False)
for ax,(q,(place,d,source)) in zip(axs[:,0],events.items()):
    d=d.copy();d['date']=pd.to_datetime(d.date)
    for kind,marker in [('annual_surge_maximum','o'),('compound','D')]:
        for matched,color in [(True,blue),(False,'0.55')]:
            mask=(d.kind==kind)&(d.storm.fillna('unattributed').ne('unattributed')==matched)
            t=d.loc[mask]
            ax.scatter(t.date,show(t.skew_surge_m,'water_level'),marker=marker,color=color,s=22,alpha=.8,label=kind.replace('_',' ')+' / '+('storm matched' if matched else 'unattributed'))
    ax.set_ylabel(label('Skew surge','water_level'));ax.text(.02,.96,place,transform=ax.transAxes,va='top')
axs[-1,0].set_xlabel('Date (UTC)')
axs[0,0].legend(loc='upper left',bbox_to_anchor=(0,1.48),ncol=2,fontsize=8)
fig.subplots_adjust(top=.82,hspace=.2)
save(fig,'extreme_event_timeline')
fig,axs=plt.subplots(1,len(events),figsize=(17,5),sharex=True,squeeze=False)
ranked={}
for ax,(q,(place,d,source)) in zip(axs[0],events.items()):
    t=d.sort_values('skew_surge_m',ascending=False).drop_duplicates('date').head(5).sort_values('skew_surge_m').copy()
    ranked[q]=(place,t,source)
    y=np.arange(len(t))
    ax.barh(y,show(t.skew_surge_m,'water_level'),color=[blue if s!='unattributed' else '0.55' for s in t.storm.fillna('unattributed')])
    labels=[str(s)+'\n'+str(dt)[:10] for s,dt in zip(t.storm.fillna('unattributed'),t.date)]
    ax.set_yticks(y,labels,fontsize=8)
    ax.set_xlabel(label('Skew surge','water_level'));ax.set_ylabel('Event (storm association; UTC date)')
    ax.text(.04,1.04,place,transform=ax.transAxes,va='bottom')
fig.subplots_adjust(wspace=.65,top=.87)
save(fig,'largest_named_events')
table=export(events,'attributed_events');export(ranked,'largest_events')
finish(table,'Annual surge maxima and declustered same-day compound events are displayed by estuary, using common date and surge axes. Circles mark annual maxima and diamonds compound events; blue indicates a HURDAT2 track match and grey an unattributed event. The ranked panels identify the five largest unique event dates per estuary. Storm matches require a track fix within 300 km and two days and indicate association, not causation; unattributed events are not classified as extratropical. Duplicate dates can appear in both event categories in the timeline and retain both roles in the full table. Observed event magnitudes have no fitted intervals. NOAA CO-OPS, USGS and NOAA HURDAT2, 1990–2023.')
