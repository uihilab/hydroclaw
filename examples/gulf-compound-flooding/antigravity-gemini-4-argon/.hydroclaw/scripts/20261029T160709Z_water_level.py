import pandas as pd
from noaa_coops import Station

inp = inputs()
station_id = str(inp['station'])
start_dt = pd.to_datetime(inp['start'])
end_dt = pd.to_datetime(inp['end'])
product = inp.get('product', 'hourly_height')
datum = inp.get('datum', 'MSL')
units = inp.get('units', 'metric')

st = Station(id=station_id)
chunks = []
for yr in range(start_dt.year, end_dt.year + 1):
    b_dt = max(start_dt, pd.Timestamp(year=yr, month=1, day=1))
    e_dt = min(end_dt, pd.Timestamp(year=yr, month=12, day=31))
    try:
        df_yr = st.get_data(
            begin_date=b_dt.strftime('%Y%m%d'),
            end_date=e_dt.strftime('%Y%m%d'),
            product=product,
            datum=datum,
            units=units,
            time_zone='gmt'
        )
        if df_yr is not None and not df_yr.empty:
            chunks.append(df_yr)
    except Exception:
        pass

if not chunks:
    fail(f"No hourly water level data returned for station {station_id}")

df = pd.concat(chunks)
df = df[~df.index.duplicated(keep='first')].sort_index()
val_col = 'v' if 'v' in df.columns else df.columns[0]
out_df = pd.DataFrame({
    'date': pd.to_datetime(df.index).strftime('%Y-%m-%d %H:%M:%S'),
    'water_level_m': pd.to_numeric(df[val_col], errors='coerce')
}).dropna(subset=['water_level_m'])

out_path = out('water_level.csv')
out_df.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'station': station_id,
    'n_records': int(len(out_df)),
    'start': str(out_df['date'].iloc[0]),
    'end': str(out_df['date'].iloc[-1])
})
