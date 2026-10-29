import pandas as pd
import numpy as np
from scipy.stats import genextreme
p=inputs();d=pd.read_csv(p['file']); x=d.skew_surge_m.dropna().to_numpy()
if len(x)<10: fail('Too few annual maxima for GEV estimation')
periods=np.asarray(p.get('return_periods',[2,5,10,25,50,100]),float)
fit=genextreme.fit(x); estimate=genextreme.ppf(1-1/periods,*fit)
rng=np.random.default_rng(41821); draws=[]
for b in range(1000):
    try:
        sample=genextreme.rvs(*fit,size=len(x),random_state=rng)
        theta=genextreme.fit(sample)
        q=genextreme.ppf(1-1/periods,*theta)
        if np.isfinite(q).all(): draws.append(q)
    except (ValueError,RuntimeError,FloatingPointError): pass
if len(draws)<900: fail('More than 10% of GEV bootstrap fits failed')
ci=np.quantile(draws,[.025,.975],axis=0)
table=pd.DataFrame({'return_period_years':periods,'return_level_m':estimate,'ci_low_m':ci[0],'ci_high_m':ci[1]})
path=out('return_levels.csv');table.to_csv(path,index=False)
complete({'output_file':str(path),'n_years':len(x),'bootstrap_successes':len(draws),'confidence':.95,'method':'Stationary GEV MLE; parametric bootstrap percentile intervals','parameters_scipy_shape_loc_scale':list(fit),'caution':'Return periods exceeding record length are extrapolations'})