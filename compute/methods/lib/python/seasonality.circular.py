import pandas as pd
import numpy as np
p=inputs();d=pd.read_csv(p['file'],parse_dates=['date'])
u=float(p.get('thresholds',[.95])[0])
surge=d.skew_surge_m>d.skew_surge_m.quantile(u);flow=d.flow_cfs>d.flow_cfs.quantile(u)
flags=pd.DataFrame({'date':d.date,'surge_days':surge.astype(int),'flow_days':flow.astype(int),'compound_days':(surge&flow).astype(int)})
monthly=flags.groupby(flags.date.dt.month)[['surge_days','flow_days','compound_days']].sum().reindex(range(1,13),fill_value=0)
monthly.index.name='month'
monthly['observed_days']=flags.groupby(flags.date.dt.month).size().reindex(range(1,13),fill_value=0)
for key in ['surge','flow','compound']:monthly[key+'_fraction']=monthly[key+'_days']/monthly.observed_days.replace(0,np.nan)
rows=[]
rng=np.random.default_rng(2067)
for key,mask in [('surge',surge),('flow',flow),('compound',surge&flow)]:
    # Fractional calendar year handles leap years.
    dates=d.loc[mask,'date']
    phases=2*np.pi*(dates.dt.dayofyear.to_numpy()-1)/np.where(dates.dt.is_leap_year,366,365)
    z=np.exp(1j*phases)
    if len(z):
        mean=z.mean();angle=float(np.angle(mean)%(2*np.pi));concentration=float(abs(mean))
        years=d.date.dt.year.unique()
        boot=[]
        for b in range(500):
            yy=rng.choice(years,size=len(years),replace=True)
            parts=[z[dates.dt.year.to_numpy()==y] for y in yy]
            zz=np.concatenate(parts)
            if len(zz):boot.append(zz.mean())
        deviations=np.angle(np.asarray(boot)*np.exp(-1j*angle))
        aci=np.quantile(deviations,[.025,.975]);rci=np.quantile(np.abs(boot),[.025,.975])
        rows.append({'kind':key,'days':len(z),'mean_phase_radians':angle,'mean_day_fraction':angle/(2*np.pi),'concentration':concentration,'phase_low_offset_radians':aci[0],'phase_high_offset_radians':aci[1],'concentration_low':rci[0],'concentration_high':rci[1]})
    else:rows.append({'kind':key,'days':0})
path=out('monthly_occurrence.csv');monthly.to_csv(path)
pd.DataFrame(rows).to_csv(out('circular_seasonality.csv'),index=False)
complete({'output_file':str(path),'circular_file':str(out('circular_seasonality.csv')),'quantile':u,'confidence':.95,'bootstrap':'500 calendar-year block resamples','occurrence':'Exceedance days; monthly fractions normalized by paired observed days'})