# GeoTIFF Rendering Implementation Plan

This plan details how to integrate the `webparsers` (`sciwrid-toolkit`) library to properly render GeoTIFFs (and other formats) inside HydroClaw's Live Monitor.

## Background Context
Currently, HydroClaw renders simple GeoJSON polygons and point markers on a `react-leaflet` map. However, rich meteorological and hydrological datasets (like CHIRPS precipitation or PRISM) often arrive as gridded data in formats like GeoTIFF, NetCDF, GRIB2, or Zarr.

You have a local `webparsers` repository (`sciwrid-toolkit`) that contains a powerful WASM-based engine capable of decoding these scientific formats directly in the browser. 

## Proposed Changes

### 1. Install `sciwrid-toolkit`
- Install the `webparsers` package from your local directory into the `hydroclaw` frontend dependencies. *(I have already completed this step to verify compatibility).*

### 2. Backend Route for Raw Files
- **File**: `server/routes/hydro-data.js`
- **Change**: Add a new `GET /api/hydro-data/local/file` endpoint that securely serves raw local data files (e.g., GeoTIFF, NetCDF) from a project's `Data` directory. This allows the frontend WASM engine to fetch and decode the bytes (using HTTP Range requests for COG GeoTIFFs).

### 3. Frontend GeoTIFF Map Layer
- **File**: `src/components/hydro-monitor/view/HydroMap.tsx`
- **Change**:
  - Import `scan`, `extractGrid`, and `gridToImageData` from `sciwrid-toolkit`.
  - When `HydroMap` receives a raster data source (e.g., a URL to a GeoTIFF), it will invoke `scan(url)` to read the metadata and bounding box.
  - It will then invoke `extractGrid(url, { ... })` to pull down the float32 array for the active map bounds.
  - Use `gridToImageData` (with a built-in color ramp like `viridis` or `RdBu`) to convert the float32 grid into a colored RGBA image.
  - Render this image onto a hidden `<canvas>`, export as a Data URL, and mount it onto the `react-leaflet` map using Leaflet's `<ImageOverlay>`.

## User Review Required

> [!IMPORTANT]  
> The `sciwrid-toolkit` extracts grids very efficiently, but rendering very large grids (e.g., global 4K resolution) directly to a Canvas in Leaflet might still cause a slight main-thread stutter if the resolution is too high. I will cap the extraction width/height to `512x512` pixels for performance, allowing Leaflet to stretch the image over the bounds. 
> 
> Let me know if you approve this approach and I'll proceed with modifying the backend route and `HydroMap.tsx`.
