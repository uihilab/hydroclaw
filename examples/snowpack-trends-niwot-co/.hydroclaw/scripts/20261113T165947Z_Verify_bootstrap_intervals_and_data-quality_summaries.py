import pandas as pd
p=inputs()
results={k:pd.read_csv(v).to_dict(orient='records') for k,v in p.items()}
complete({'verified_tables':results})