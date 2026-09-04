# GeoTIFF Rendering Integration

I have successfully integrated your `webparsers` (`sciwrid-toolkit`) repository into HydroClaw! 

The Live Hydro Monitor is now fully capable of rendering high-performance GeoTIFFs, NetCDF, GRIB2, and Zarr formats natively in the browser without relying on external GIS servers.

## What was changed

1. **`sciwrid-toolkit` Installed**: Linked your local `webparsers` repo into HydroClaw's dependencies.
2. **Backend Raw File Route**: Added a new secure endpoint (`GET /api/hydro-data/local/file`) in `server/routes/hydro-data.js` to serve local datasets directly from project folders. It fully supports `HTTP Range` headers, which is critical for Cloud-Optimized GeoTIFFs (COG), allowing the WASM engine to selectively download only the required bytes.
3. **`HydroMap.tsx` Overhaul**: 
    - The Leaflet map now accepts an optional `rasterUrl` property.
    - If provided, it uses the `sciwrid-toolkit` WASM engine (`scan()`, `extractGrid()`) to decode the file directly in the browser.
    - The extracted data is processed through `gridToImageData()` using a standard `viridis` color ramp.
    - The generated image is dynamically projected onto the map using Leaflet's `<ImageOverlay>` component.
    - The map automatically centers and fits its zoom bounds around the exact bounding box of the raster data.

## How to test

To see this in action, simply pass a `rasterUrl` prop to `<HydroMap>`. For example, if you have a local GeoTIFF file in your project:
```jsx
<HydroMap 
  vertical="climatological" 
  data={[]} 
  rasterUrl="/api/hydro-data/local/file?filePath=/absolute/path/to/project/Data/sample.tif" 
/>
```
Or you can point it to an external Cloud-Optimized GeoTIFF HTTP URL!
