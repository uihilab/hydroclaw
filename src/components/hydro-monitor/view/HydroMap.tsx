import React, { useEffect, useState, useRef } from "react";
import { MapContainer, GeoJSON, CircleMarker, Popup, useMap, ImageOverlay } from "react-leaflet";
import { saveToCache, loadFromCache } from "../../../utils/indexedDB";
import "leaflet/dist/leaflet.css";
import 'maplibre-gl/dist/maplibre-gl.css';
import 'maplibre-gl';
import '@maplibre/maplibre-gl-leaflet';
import L from "leaflet";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({ iconRetinaUrl: markerIcon2x, iconUrl: markerIcon, shadowUrl: markerShadow });

const _leafletStyle = document.createElement('style');
_leafletStyle.innerHTML = [
  '.leaflet-container { background: #1a1f2e; font-family: inherit; }',
  '.leaflet-popup-content-wrapper { border-radius: 10px; box-shadow: 0 10px 25px rgba(0,0,0,0.4); background: #1e2435; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.1); }',
  '.leaflet-popup-tip { background: #1e2435; }',
  '.leaflet-popup-content { color: #e2e8f0; }',
  '.maplibregl-ctrl-attrib { font-size: 9px !important; opacity: 0.5; }',
].join(' ');
if (!document.getElementById('hydro-map-styles')) {
  _leafletStyle.id = 'hydro-map-styles';
  document.head.appendChild(_leafletStyle);
}

interface HydroMapProps {
  vertical: string;
  data: any[];
  geoJSON?: any;
  rasterUrl?: string;
  onBboxSelect?: (bbox: [number, number, number, number] | null) => void;
  nwsAlerts?: any[];
  rasterOpacity?: number;
}

// =====================================================================
// Constants
// =====================================================================
const NA_BBOX: [number, number, number, number] = [-130, 20, -60, 55];
const RASTER_WIDTH  = 1024;
const RASTER_HEIGHT = 768;

// =====================================================================
// Module-level caches — all survive React re-renders, remounts, StrictMode
// =====================================================================

// (1) In-flight download deduplication.
//     If two renders race to fetch the same URL they share ONE Promise.
const _fetchLocks = new Map<string, Promise<ArrayBuffer>>();

// (2) Trimmed blob URLs — KEPT ALIVE for the entire browser session.
//     Key: source url  Value: blob: URL pointing to the trimmed/clipped data in memory.
//     Variable switching reads from this blob — ZERO downloads, ZERO IndexedDB reads.
const _trimmedBlobUrls = new Map<string, string>();

// (3) Rendered PNGs.
//     Key: `${url}::${varDisplayName}`  Value: PNG data URL + bounds + legend info.
//     Switching BACK to a previously rendered variable is instant.
const _renderCache = new Map<string, {
  imgUrl: string;
  bounds: [[number, number], [number, number]];
  minMax: [number, number];
  units: string;
}>();

// (4) Variable name lists.
//     Key: source url  Value: { display[], canonical[] }
//     Populated on first scan; never repeated.
const _varCache = new Map<string, { display: string[]; canonical: string[] }>();

// =====================================================================
// Helpers
// =====================================================================

async function _fetchOnce(url: string): Promise<ArrayBuffer> {
  const existing = _fetchLocks.get(url);
  if (existing) return existing;
  const p = fetch(url)
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .finally(() => _fetchLocks.delete(url));
  _fetchLocks.set(url, p);
  return p;
}

function _dedupVars(raw: string[]): { display: string[]; canonical: string[] } {
  const seen = new Map<string, number>();
  const display = raw.map(name => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    return n === 0 ? name : `${name} (${n})`;
  });
  return { display, canonical: raw };
}

// =====================================================================
// RasterOverlay
//
// Download path (runs AT MOST ONCE per url per day):
//   fetch(url) -> ArrayBuffer
//   -> trim(blobUrl, { bbox: NA_BBOX }) -> Uint8Array   [clips to NA]
//   -> saveToCache(IndexedDB)                           [persist across page loads]
//   -> URL.createObjectURL(trimmedBlob)
//   -> _trimmedBlobUrls.set(url, trimmedBlobUrl)        [keep alive for session]
//   -> URL.revokeObjectURL(rawBlobUrl)                  [release 514 MB]
//
// Variable-switch path (runs for each new variable within the session):
//   trimmedBlobUrl = _trimmedBlobUrls.get(url)          [already in memory]
//   -> extractGrid(trimmedBlobUrl, { variable, bbox, w, h })
//   -> render PNG -> _renderCache.set(url::var, ...)
//
// Fast path (variable already rendered this session):
//   _renderCache.get(url::var) -> set state, return
// =====================================================================
const RasterOverlay = ({ url, opacity = 0.75 }: { url: string; opacity?: number }) => {
  const [imgUrl,        setImgUrl]        = useState<string | null>(null);
  const [bounds,        setBounds]        = useState<[[number,number],[number,number]] | null>(null);
  const [isRendering,   setIsRendering]   = useState(false);
  const [loadingLabel,  setLoadingLabel]  = useState("");
  const [availableVars, setAvailableVars] = useState<string[]>([]);
  const [selectedVar,   setSelectedVar]   = useState<string>("");
  const [minMax,        setMinMax]        = useState<[number,number] | null>(null);
  const [varUnits,      setVarUnits]      = useState<string>("");

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        const { scan, extractGrid, gridToImageData, trim } = await import("sciwrid-toolkit");

        // ------------------------------------------------------------------
        // FAST PATH: PNG already rendered this session for this url+variable
        // ------------------------------------------------------------------
        const knownVars    = _varCache.get(url);
        const targetDisplay = selectedVar || knownVars?.display[0] || null;
        const fastKey      = targetDisplay ? `${url}::${targetDisplay}` : null;

        if (fastKey && _renderCache.has(fastKey)) {
          const c = _renderCache.get(fastKey)!;
          if (!cancelled) {
            setImgUrl(c.imgUrl); setBounds(c.bounds);
            setMinMax(c.minMax); setVarUnits(c.units);
            if (knownVars) setAvailableVars(knownVars.display);
          }
          return;
        }

        setIsRendering(true);

        // ------------------------------------------------------------------
        // ACQUIRE TRIMMED BLOB URL
        // Priority: (a) session memory  (b) IndexedDB  (c) download+trim
        // ------------------------------------------------------------------
        let trimmedBlobUrl = _trimmedBlobUrls.get(url) ?? null;

        if (!trimmedBlobUrl) {
          const today        = new Date().toISOString().slice(0, 10);
          const trimCacheKey = `raster-trim-${encodeURIComponent(url).slice(-60)}-${today}`;
          const cached       = await loadFromCache(trimCacheKey);

          if (cached?.data) {
            // IndexedDB hit — no network needed
            setLoadingLabel("Restoring trimmed dataset from cache...");
            const rawData = cached.data as Uint8Array;
            const blob = new Blob([rawData.buffer.slice(0) as ArrayBuffer]);
            trimmedBlobUrl = URL.createObjectURL(blob);
            _trimmedBlobUrls.set(url, trimmedBlobUrl);
          } else {
            // Cold path — download once
            setLoadingLabel("Downloading dataset (once)...");
            const rawBuf     = await _fetchOnce(url);
            if (cancelled) return;

            const rawBlob    = new Blob([rawBuf]);
            const rawBlobUrl = URL.createObjectURL(rawBlob);
            let trimmedBytes: Uint8Array;

            try {
              // Scan variable names from the raw file so trim knows what to keep
              // and we can skip a redundant scan later.
              setLoadingLabel("Scanning variables...");
              const rawMeta = await scan(rawBlobUrl);
              if (cancelled) return;
              const rawNames: string[] = rawMeta.variable_names ||
                (rawMeta.variables ? rawMeta.variables.map((v: any) => v.name) : []);
              if (!_varCache.get(url)) {
                _varCache.set(url, _dedupVars(rawNames));
              }

              setLoadingLabel("Trimming to North America...");
              try {
                // Pass all canonical variable names — trim keeps them all but clips the bbox
                const result = await trim(rawBlobUrl, { variables: rawNames, bbox: NA_BBOX });
                trimmedBytes = new Uint8Array(result.bytes.buffer.slice(0) as ArrayBuffer);
              } catch {
                // Format does not support bbox trim (e.g. GRIB2) — store full buffer.
                // extractGrid will still clip spatially when rasterising.
                trimmedBytes = new Uint8Array(rawBuf.slice(0));
              }
            } finally {
              URL.revokeObjectURL(rawBlobUrl); // rawBuf (514 MB) is now GC-eligible
            }

            // Persist to IndexedDB for future page loads
            saveToCache(trimCacheKey, trimmedBytes, { url, date: today }).catch(() => {});

            // Keep the trimmed blob URL alive for the rest of this session
            const trimmedBlob = new Blob([trimmedBytes.buffer.slice(0) as ArrayBuffer]);
            trimmedBlobUrl = URL.createObjectURL(trimmedBlob);
            _trimmedBlobUrls.set(url, trimmedBlobUrl);
          }
        }

        if (!trimmedBlobUrl || cancelled) return;

        // ------------------------------------------------------------------
        // SCAN variable list (once per url per session)
        // ------------------------------------------------------------------
        let vars = _varCache.get(url);
        if (!vars) {
          setLoadingLabel("Reading variable list...");
          const meta = await scan(trimmedBlobUrl);
          if (cancelled) return;
          const rawNames: string[] = meta.variable_names ||
            (meta.variables ? meta.variables.map((v: any) => v.name) : []);
          vars = _dedupVars(rawNames);
          _varCache.set(url, vars);
        }

        if (cancelled) return;
        setAvailableVars(vars.display);

        // ------------------------------------------------------------------
        // Resolve which variable to render
        // ------------------------------------------------------------------
        const activeDisplay   = (selectedVar && vars.display.includes(selectedVar))
          ? selectedVar : vars.display[0];
        const activeIdx       = vars.display.indexOf(activeDisplay);
        const activeCanonical = vars.canonical[activeIdx >= 0 ? activeIdx : 0];

        // Initialise selectedVar — re-run will hit _renderCache (fast path above)
        if (!selectedVar || !vars.display.includes(selectedVar)) {
          if (!cancelled) setSelectedVar(activeDisplay);
        }

        // Check render cache with the resolved variable name
        const resolvedKey = `${url}::${activeDisplay}`;
        if (_renderCache.has(resolvedKey)) {
          const c = _renderCache.get(resolvedKey)!;
          if (!cancelled) {
            setImgUrl(c.imgUrl); setBounds(c.bounds);
            setMinMax(c.minMax); setVarUnits(c.units);
          }
          return;
        }

        // ------------------------------------------------------------------
        // EXTRACT GRID — reads from trimmed blob in memory, zero network
        // ------------------------------------------------------------------
        setLoadingLabel(`Extracting ${activeDisplay}...`);
        const grid = await extractGrid(trimmedBlobUrl, {
          variable: activeCanonical,
          bbox: NA_BBOX,
          width:  RASTER_WIDTH,
          height: RASTER_HEIGHT,
        });
        if (cancelled) return;

        // ------------------------------------------------------------------
        // RENDER to PNG
        // ------------------------------------------------------------------
        setLoadingLabel("Rendering...");
        const img    = gridToImageData(grid, { ramp: "viridis" });
        const canvas = document.createElement("canvas");
        canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx || cancelled) return;
        ctx.putImageData(
          new ImageData(img.data as unknown as Uint8ClampedArray<ArrayBuffer>, img.width, img.height),
          0, 0,
        );
        const pngDataUrl = canvas.toDataURL("image/png");

        const ab = grid.bbox as [number, number, number, number];
        const lb: [[number,number],[number,number]] = [[ab[1], ab[0]], [ab[3], ab[2]]];

        let mn = Infinity, mx = -Infinity;
        for (let i = 0; i < grid.data.length; i++) {
          const v = grid.data[i];
          if (!isNaN(v) && v > -9999) { if (v < mn) mn = v; if (v > mx) mx = v; }
        }

        // Store in render cache — next switch to this variable is instant
        _renderCache.set(resolvedKey, {
          imgUrl: pngDataUrl, bounds: lb,
          minMax: mn !== Infinity ? [mn, mx] : [0, 0],
          units:  grid.units || "",
        });

        if (!cancelled) {
          setImgUrl(pngDataUrl); setBounds(lb);
          if (mn !== Infinity) setMinMax([mn, mx]);
          setVarUnits(grid.units || "");
        }

      } catch (err) {
        console.error("RasterOverlay render failed:", err);
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    };

    run();
    return () => { cancelled = true; };
  }, [url, selectedVar]);

  return (
    <>
      {imgUrl && bounds && <ImageOverlay url={imgUrl} bounds={bounds} opacity={opacity} />}

      {isRendering && (
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(248,250,252,0.4)", backdropFilter: "blur(1px)", pointerEvents: "none" }}>
          <div style={{ background: "rgba(15,20,35,0.9)", border: "1px solid rgba(255,255,255,0.1)", color: "#94a3b8", borderRadius: "10px", padding: "10px 16px", display: "flex", alignItems: "center", gap: "10px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}>
            <div style={{ width: "14px", height: "14px", border: "2px solid #0284c7", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.7s linear infinite", flexShrink: 0 }} />
            <span style={{ fontSize: "12px", fontWeight: 600, color: "#475569", fontFamily: "monospace" }}>{loadingLabel}</span>
          </div>
        </div>
      )}

      {availableVars.length > 0 && (
        <div style={{ position: "absolute", bottom: "24px", right: "16px", zIndex: 1000, background: "rgba(15,20,35,0.9)", border: "1px solid rgba(255,255,255,0.1)", color: "#94a3b8", borderRadius: "12px", padding: "14px 16px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)", width: "260px", pointerEvents: "auto" }}>
          <div style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "8px" }}>Raster Layer</div>
          <select value={selectedVar} onChange={e => setSelectedVar(e.target.value)} style={{ width: "100%", marginBottom: "10px", padding: "5px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "13px", background: "#f8fafc", outline: "none", color: "#1e293b" }}>
            {availableVars.map((v, i) => <option key={i} value={v}>{v}</option>)}
          </select>
          {minMax && (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#475569", marginBottom: "4px", fontFamily: "monospace" }}>
                <span>{minMax[0].toFixed(2)}</span>
                {varUnits && <span style={{ color: "#94a3b8" }}>{varUnits}</span>}
                <span>{minMax[1].toFixed(2)}</span>
              </div>
              <div style={{ height: "10px", width: "100%", borderRadius: "4px", background: "linear-gradient(to right, #440154, #482878, #3e4989, #31688e, #26828e, #1f9e89, #35b779, #6ece58, #b5de2b, #fde725)" }} />
            </>
          )}
        </div>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </>
  );
};

// =====================================================================
// Vector styling helpers
// =====================================================================
const getDroughtColor = (dm: number) => {
  const colors = ["#fde047", "#fb923c", "#f97316", "#ef4444", "#991b1b"];
  return colors[dm] ?? "#cbd5e1";
};

const getGDACSColor = (severity: string) => {
  const s = (severity || '').toLowerCase();
  if (s === 'red') return '#ef4444';
  if (s === 'orange') return '#f97316';
  if (s === 'green') return '#22c55e';
  return '#94a3b8';
};

const getFeatureStyle = (vertical: string, feature: any) => {
  let fillColor = "#cbd5e1";
  if (vertical === "drought") fillColor = getDroughtColor(feature?.properties?.DM ?? -1);
  return { fillColor, weight: 1, opacity: 0.8, color: "#ffffff", fillOpacity: 0.65 };
};

const onEachFeature = (feature: any, layer: any) => {
  const p = feature?.properties || {};
  let html = `<strong>${p.Name || p.STATE || "Region"}</strong>`;
  if (p.DM !== undefined) {
    const labels = ["D0 Abnormally Dry","D1 Moderate","D2 Severe","D3 Extreme","D4 Exceptional"];
    html += `<br/>${labels[p.DM] ?? `D${p.DM}`} Drought`;
  }
  if (p.Shape_Area) html += `<br/>Area: ${(p.Shape_Area / 1e6).toFixed(0)} km\u00b2`;
  layer.bindPopup(html);
};

const MapUpdater = ({ geoJSON, pointData, vertical }: { geoJSON: any; pointData: any[]; vertical: string }) => {
  const map = useMap();
  useEffect(() => {
    const isGlobal = vertical === 'global-hazards' || vertical === 'climatological';
    if (isGlobal && !geoJSON?.features?.length && !pointData?.length) {
      map.setView([20, 0], 2); // world view
      return;
    }
    if (geoJSON?.features?.length > 0) {
      try {
        const b = L.geoJSON(geoJSON).getBounds();
        if (b.isValid()) map.fitBounds(b, { padding: [50, 50], maxZoom: isGlobal ? 5 : 6 });
      } catch {}
    } else if (pointData?.length > 0) {
      const bounds = L.latLngBounds(pointData.filter(p => p.lat && p.lon).map(p => [p.lat, p.lon] as [number, number]));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [60, 60], maxZoom: 7 });
    } else {
      map.setView([39.8283, -98.5795], 4); // US fallback for surface/drought
    }
  }, [geoJSON, pointData, map, vertical]);
  return null;
};

const BboxSelector = ({ onBboxSelect, active }: { onBboxSelect: (bbox: [number,number,number,number]) => void; active: boolean }) => {
  const map = useMap();
  const rectRef = useRef<L.Rectangle | null>(null);
  const startRef = useRef<L.LatLng | null>(null);

  useEffect(() => {
    if (!active) {
      map.dragging.enable();
      if (rectRef.current) { map.removeLayer(rectRef.current); rectRef.current = null; }
      return;
    }
    map.dragging.disable();
    map.getContainer().style.cursor = 'crosshair';

    const onMouseDown = (e: L.LeafletMouseEvent) => {
      startRef.current = e.latlng;
      if (rectRef.current) map.removeLayer(rectRef.current);
      rectRef.current = L.rectangle([e.latlng, e.latlng], {
        color: '#0284c7', weight: 2, fillOpacity: 0.1, dashArray: '6 4'
      }).addTo(map);
    };
    const onMouseMove = (e: L.LeafletMouseEvent) => {
      if (!startRef.current || !rectRef.current) return;
      rectRef.current.setBounds(L.latLngBounds(startRef.current, e.latlng));
    };
    const onMouseUp = (e: L.LeafletMouseEvent) => {
      if (!startRef.current) return;
      const bounds = L.latLngBounds(startRef.current, e.latlng);
      if (bounds.isValid() && bounds.getNorthEast().distanceTo(bounds.getSouthWest()) > 1000) {
        const sw = bounds.getSouthWest();
        const ne = bounds.getNorthEast();
        onBboxSelect([sw.lng, sw.lat, ne.lng, ne.lat]);
      }
      startRef.current = null;
    };

    map.on('mousedown', onMouseDown);
    map.on('mousemove', onMouseMove);
    map.on('mouseup', onMouseUp);
    return () => {
      map.off('mousedown', onMouseDown);
      map.off('mousemove', onMouseMove);
      map.off('mouseup', onMouseUp);
      map.dragging.enable();
      map.getContainer().style.cursor = '';
    };
  }, [active, map, onBboxSelect]);
  return null;
};

const RASTER_PRESETS = [
  { id: 'GFS', label: 'NOAA GFS (Global)', getUrl: (dateStr: string) =>
    `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${dateStr}/00/atmos/gfs.t00z.pgrb2.0p25.f000` },
  { id: 'CHIRPS', label: 'CHIRPS Precip', getUrl: (dateStr: string) => {
    const y = dateStr.slice(0,4);
    return `https://data.chc.ucsb.edu/products/CHIRPS-2.0/global_monthly/netcdf/chirps-v2.0.${y}.months_p05.nc`;
  }},
  { id: 'PDSI', label: 'PDSI Drought Index', getUrl: () =>
    'https://www.ncei.noaa.gov/pub/data/nidis/pdsi/PDSI-PM_m_1895-current.nc' },
  { id: 'none', label: 'No Raster Layer', getUrl: () => '' },
];

const MapLibreLayer = ({ style }: { style: string }) => {
  const map = useMap();
  useEffect(() => {
    const mlLayer = (L as any).maplibreGL({ style, attribution: '© OpenFreeMap contributors' }).addTo(map);
    // THE FIX: force resize after DOM settles to prevent blank canvas
    const t = setTimeout(() => {
      map.invalidateSize();
      if (typeof mlLayer.getMaplibreMap === 'function') {
        const glMap = mlLayer.getMaplibreMap();
        if (glMap) glMap.resize();
      } else if (mlLayer._glMap) {
        mlLayer._glMap.resize();
      }
    }, 250);
    return () => {
      clearTimeout(t);
      try { map.removeLayer(mlLayer); } catch {}
    };
  }, [map, style]);
  return null;
};

// =====================================================================
// Main HydroMap component
// =====================================================================
export const HydroMap: React.FC<HydroMapProps> = ({ vertical, data, geoJSON, rasterUrl, onBboxSelect, rasterOpacity }) => {
  const hasFeatures = geoJSON?.features?.length > 0;
  const [selectingBbox, setSelectingBbox] = useState(false);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "480px" }}>
      <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 1000, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
        <button
          onClick={() => setSelectingBbox(v => !v)}
          style={{
            padding: '8px 16px', borderRadius: 8, fontSize: 12, fontWeight: 700,
            background: selectingBbox ? '#0284c7' : 'rgba(15,20,35,0.85)',
            color: selectingBbox ? '#fff' : '#94a3b8',
            border: `1px solid ${selectingBbox ? '#0284c7' : 'rgba(255,255,255,0.15)'}`,
            boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
            backdropFilter: 'blur(8px)',
            cursor: 'pointer', letterSpacing: '0.03em'
          }}
        >
          {selectingBbox ? 'Cancel Selection' : 'Select Region'}
        </button>
        {selectingBbox && (
          <div style={{ padding: '6px 10px', borderRadius: 6, fontSize: 10, fontWeight: 600, background: 'rgba(2,132,199,0.15)', color: '#38bdf8', border: '1px solid rgba(2,132,199,0.3)', backdropFilter: 'blur(8px)', letterSpacing: '0.03em' }}>
            Click and drag to draw analysis zone
          </div>
        )}
      </div>

      <MapContainer center={[39.8283, -98.5795]} zoom={4} style={{ minHeight: "480px", height: "100%", width: "100%", zIndex: 1 }}>
        {!rasterUrl && <MapUpdater geoJSON={geoJSON} pointData={data} vertical={vertical} />}
        {onBboxSelect && (
          <BboxSelector 
            active={selectingBbox} 
            onBboxSelect={(b) => { setSelectingBbox(false); onBboxSelect(b); }} 
          />
        )}

        <MapLibreLayer style="https://tiles.openfreemap.org/styles/bright" />

        {rasterUrl && <RasterOverlay url={rasterUrl} opacity={rasterOpacity} />}

        {vertical === 'global-hazards' && hasFeatures && (
          <>
            {geoJSON.features.map((feature: any, i: number) => {
              const props = feature.properties || {};
              const lat = props.lat ?? feature.geometry?.coordinates?.[1];
              const lon = props.lon ?? feature.geometry?.coordinates?.[0];
              if (!lat || !lon) return null;
              const color = getGDACSColor(props.severity);
              const alertScore = props.alertscore || props.alertScore || 0;
              const radius = Math.max(6, Math.min(18, 6 + alertScore / 20));
              return (
                <CircleMarker
                  key={`gdacs-${i}`}
                  center={[lat, lon]}
                  radius={radius}
                  pathOptions={{ fillColor: color, color: '#fff', weight: 2, fillOpacity: 0.85 }}
                >
                  <Popup>
                    <div style={{ minWidth: 200 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4, color: '#38bdf8' }}>
                        {props.eventtype || props.eventType || 'Hazard Event'}
                      </div>
                      <div style={{ fontSize: 12, marginBottom: 2 }}>{props.country || 'Unknown location'}</div>
                      {props.title && <div style={{ fontSize: 11, opacity: 0.8, marginBottom: 4, lineHeight: 1.4 }}>{props.title}</div>}
                      {props.alertscore != null && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                          <span style={{ fontSize: 10, opacity: 0.6 }}>ALERT SCORE</span>
                          <span style={{ fontWeight: 700, color: '#f97316' }}>{props.alertscore}</span>
                        </div>
                      )}
                      {props.pubDate && (
                        <div style={{ fontSize: 10, opacity: 0.5, marginTop: 4 }}>
                          {new Date(props.pubDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </div>
                      )}
                    </div>
                  </Popup>
                </CircleMarker>
              );
            })}
          </>
        )}

        {vertical !== 'global-hazards' && !rasterUrl && hasFeatures && (
          <GeoJSON
            key={`${vertical}-geojson`}
            data={geoJSON}
            style={(feature) => getFeatureStyle(vertical, feature)}
            onEachFeature={onEachFeature}
          />
        )}

        {!rasterUrl && !hasFeatures && data.map((pt, i) => (
          <CircleMarker
            key={i}
            center={[pt.lat || 39.5, pt.lon || -98.35]}
            radius={7}
            pathOptions={{ fillColor: pt.severity === "warning" ? "#ef4444" : "#0284c7", color: "#ffffff", weight: 2, fillOpacity: 0.85 }}
          >
            <Popup><strong>{pt.name || "Data Point"}</strong>{pt.value && <><br />{pt.value} {pt.unit}</>}</Popup>
          </CircleMarker>
        ))}
      </MapContainer>

      {vertical === "drought" && !rasterUrl && (
        <div style={{ position: "absolute", bottom: "24px", right: "16px", background: "rgba(15,20,35,0.9)", border: "1px solid rgba(255,255,255,0.1)", color: "#94a3b8", borderRadius: "12px", padding: "14px 16px", zIndex: 1000, boxShadow: "0 4px 12px rgba(0,0,0,0.1)", pointerEvents: "none", fontSize: "12px" }}>
          <div style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "8px" }}>Drought Categories</div>
          {[
            { c: "#fde047", l: "D0 \u2014 Abnormally Dry" },
            { c: "#fb923c", l: "D1 \u2014 Moderate Drought" },
            { c: "#f97316", l: "D2 \u2014 Severe Drought" },
            { c: "#ef4444", l: "D3 \u2014 Extreme Drought" },
            { c: "#991b1b", l: "D4 \u2014 Exceptional Drought" },
          ].map((item, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "5px" }}>
              <div style={{ width: "14px", height: "14px", background: item.c, borderRadius: "3px", flexShrink: 0 }} />
              <span>{item.l}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

