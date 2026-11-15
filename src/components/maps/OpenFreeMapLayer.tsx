import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@maplibre/maplibre-gl-leaflet';
// MapLibre 6 draws tiles in a worker it loads from its own file, next to its module. Vite
// pre-bundles and renames the module, so that file is not found and the basemap stays blank;
// let Vite bundle the worker and give MapLibre its address.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(maplibreWorkerUrl);

// OpenFreeMap vector basemap (no key) inside a react-leaflet map, as in
// HydroBlox. 'positron' is the quiet light style; 'dark' follows the theme.
const STYLES = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

export type OpenFreeMapStyle = keyof typeof STYLES;

const ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> '
  + '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export default function OpenFreeMapLayer({ style }: { style?: OpenFreeMapStyle }) {
  const map = useMap();
  useEffect(() => {
    const dark = document.documentElement.classList.contains('dark');
    const layer = (L as unknown as { maplibreGL: (o: object) => L.Layer }).maplibreGL({
      style: STYLES[style || (dark ? 'dark' : 'positron')],
      attribution: ATTRIBUTION,
    });
    layer.addTo(map);
    return () => { layer.remove(); };
  }, [map, style]);
  return null;
}
