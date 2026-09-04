#!/usr/bin/env python3
"""
Download Louisiana state boundary from US Census TIGER/Line files
"""
import geopandas as gpd
import os

# Output directory
OUTPUT_DIR = '../../data/raw/boundaries'
os.makedirs(OUTPUT_DIR, exist_ok=True)

# Louisiana FIPS code is 22
# Using Census TIGER/Line data via geopandas read_file with URL
url = "https://www2.census.gov/geo/tiger/TIGER2020/STATE/tl_2020_us_state.zip"

print("Downloading US states...")
states = gpd.read_file(url)

# Filter for Louisiana (FIPS code: 22, STATEFP: '22')
louisiana = states[states['STATEFP'] == '22']

if len(louisiana) == 0:
    print("Louisiana not found! Trying alternative...")
    # Try by name
    louisiana = states[states['NAME'] == 'Louisiana']

# Save as GeoJSON
output_path = os.path.join(OUTPUT_DIR, 'Louisiana.geojson')
louisiana.to_file(output_path, driver='GeoJSON')

print(f"Louisiana boundary saved to: {output_path}")
print(f"Bounds: {louisiana.total_bounds}")
print(f"CRS: {louisiana.crs}")
