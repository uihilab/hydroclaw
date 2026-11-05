import pandas as pd
import numpy as np
p=inputs(); d=pd.read_csv(p['file'],parse_dates=['date']).set_index('date').sort_index()
rows=[]; coverage=[]
for year,g in d.groupby(d.index.year):
    # Cycle bounds preserve expected cycles even where observations are absent.
    full=pd.date_range(str(year)+'-01-01',str(year+1)+'-01-01',freq='h',inclusive='left')
    valid=set()
    for _,r in g.dropna(subset=['skew_surge_m']).iterrows():
        valid.update(pd.date_range(pd.Timestamp(r['cycle_start']),pd.Timestamp(r['cycle_end']),freq='h'))
    fraction=len(set(full)&valid)/len(full)
    coverage.append({'year':int(year),'coverage':fraction,'included':fraction>=float(p.get('min_coverage',.9))})
    if fraction>=float(p.get('min_coverage',.9)):
        t=g.skew_surge_m.idxmax()
        rows.append({'date':t,'year':int(year),'skew_surge_m':g.loc[t,'skew_surge_m'],'coverage':fraction})
pd.DataFrame(coverage).to_csv(out('annual_coverage.csv'),index=False)
result=pd.DataFrame(rows,columns=['date','year','skew_surge_m','coverage'])
path=out('annual_max.csv');result.to_csv(path,index=False)
if len(result)<10: fail('Fewer than 10 years meet 90% annual coverage; review data before extreme-value fitting')
complete({'output_file':str(path),'years':len(result),'coverage_file':str(out('annual_coverage.csv'))})