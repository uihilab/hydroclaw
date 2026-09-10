import express from 'express';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const router = express.Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

// GET /api/hydro-data/sources
router.get('/sources', (req, res) => {
    const sources = [
        {
            id: 'ERA5',
            name: 'ERA5 Reanalysis',
            vertical: 'climatological',
            accessType: 'external',
            description: 'ECMWF Reanalysis v5 atmospheric data',
            formats: ['NetCDF', 'GRIB'],
            requiredCredentials: ['CDS_API_KEY'],
            exampleParams: { bbox: [-120, 30, -110, 40], variables: ['total_precipitation'] }
        },
        {
            id: 'CHIRPS',
            name: 'CHIRPS Precipitation',
            vertical: 'climatological',
            accessType: 'external',
            description: 'Climate Hazards Group InfraRed Precipitation with Station data',
            formats: ['GeoTIFF', 'NetCDF'],
            requiredCredentials: [],
            exampleParams: { region: 'global', period: 'monthly' }
        },
        {
            id: 'PRISM',
            name: 'PRISM Climate Data',
            vertical: 'climatological',
            accessType: 'external',
            description: 'PRISM high-resolution spatial climate data for the US',
            formats: ['BIL', 'CSV'],
            requiredCredentials: [],
            exampleParams: { variable: 'ppt', resolution: '4km' }
        },
        {
            id: 'DAYMET',
            name: 'Daymet',
            vertical: 'climatological',
            accessType: 'external',
            description: 'Daily surface weather and climatological summaries',
            formats: ['NetCDF', 'CSV'],
            requiredCredentials: [],
            exampleParams: { lat: 40.0, lon: -105.0 }
        },
        {
            id: 'USGS-NWIS-streamflow',
            name: 'USGS NWIS Streamflow',
            vertical: 'surface',
            accessType: 'both',
            description: 'USGS National Water Information System - Instantaneous Values for streamflow',
            formats: ['JSON', 'CSV'],
            requiredCredentials: [],
            exampleParams: { site: '09380000', period: '7d' }
        },
        {
            id: 'USGS-NWIS-groundwater',
            name: 'USGS NWIS Groundwater',
            vertical: 'groundwater',
            accessType: 'both',
            description: 'USGS National Water Information System - Groundwater Levels',
            formats: ['JSON', 'CSV'],
            requiredCredentials: [],
            exampleParams: { site: '434400121275801', period: '30d' }
        },
        {
            id: 'NOAA-DroughtMonitor',
            name: 'NOAA Drought Monitor',
            vertical: 'drought',
            accessType: 'external',
            description: 'US Drought Monitor weekly classifications',
            formats: ['GeoJSON'],
            requiredCredentials: [],
            exampleParams: { region: 'US', date: '2023-01-01' }
        },
        {
            id: 'GLEAM',
            name: 'GLEAM Evaporation',
            vertical: 'climatological',
            accessType: 'external',
            description: 'Global Land Evaporation Amsterdam Model',
            formats: ['NetCDF'],
            requiredCredentials: [],
            exampleParams: { version: 'v3.8a' }
        },
        {
            id: 'SMAP',
            name: 'NASA SMAP',
            vertical: 'subsurface',
            accessType: 'external',
            description: 'Soil Moisture Active Passive missions',
            formats: ['HDF5'],
            requiredCredentials: ['NASA_EARTHDATA_LOGIN'],
            exampleParams: { level: 'L3', date: '2023-05-01' }
        },
        {
            id: 'GRACE-FO',
            name: 'GRACE Follow-On',
            vertical: 'groundwater',
            accessType: 'external',
            description: 'Gravity Recovery and Climate Experiment Follow-On',
            formats: ['NetCDF', 'ASCII'],
            requiredCredentials: ['NASA_EARTHDATA_LOGIN'],
            exampleParams: { solution: 'JPL_RL06.1' }
        }
    ];
    res.json(sources);
});

// GET /api/hydro-data/usgs/streamflow
router.get('/usgs/streamflow', async (req, res) => {
    try {
        let { site, period = '7d', format = 'json' } = req.query;
        if (!site) {
            return res.status(400).json({ error: 'Site number is required' });
        }

        // USGS requires ISO-8601 duration format for periods (e.g., P7D instead of 7d)
        if (period.match(/^\d+d$/i)) {
            period = `P${period.toUpperCase()}`;
        }

        const url = `https://waterservices.usgs.gov/nwis/iv/?format=${format}&sites=${site}&period=${period}&parameterCd=00060`;
        const response = await fetch(url);
        
        if (!response.ok) {
            return res.status(response.status).json({ error: 'Failed to fetch from USGS API' });
        }

        if (format === 'csv') {
            const text = await response.text();
            return res.type('text/csv').send(text);
        }

        const data = await response.json();
        
        if (!data.value || !data.value.timeSeries || data.value.timeSeries.length === 0) {
            return res.status(404).json({ error: 'Site not found or no data available for this period' });
        }

        const results = data.value.timeSeries.map((timeSeries) => {
            const siteName = timeSeries.sourceInfo.siteName;
            const lat = timeSeries.sourceInfo?.geoLocation?.geogLocation?.latitude;
            const lon = timeSeries.sourceInfo?.geoLocation?.geogLocation?.longitude;
            const unit = timeSeries.variable.unit.unitCode;
            const siteCode = timeSeries.sourceInfo.siteCode[0].value;
            
            const values = timeSeries.values[0].value || [];
            const normalizedData = values.map(v => ({
                datetime: v.dateTime,
                value: parseFloat(v.value)
            }));
            
            return {
                site: siteCode,
                siteName,
                lat,
                lon,
                period,
                unit,
                data: normalizedData
            };
        });

        res.json({
            sites: results.map(r => r.site),
            data: results // Now returning array of results
        });

    } catch (error) {
        console.error('USGS Streamflow error:', error);
        res.status(500).json({ error: 'Internal server error while fetching streamflow data' });
    }
});

// GET /api/hydro-data/usgs/groundwater
router.get('/usgs/groundwater', async (req, res) => {
    try {
        let { site, period = '30d' } = req.query;
        if (!site) {
            return res.status(400).json({ error: 'Site number is required' });
        }

        if (period.match(/^\d+d$/i)) {
            period = `P${period.toUpperCase()}`;
        }

        // USGS groundwater levels (Depth to water level, ft below land surface) uses parameterCd=72019 on the IV endpoint
        const url = `https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${site}&period=${period}&parameterCd=72019`;
        const response = await fetch(url);
        
        if (!response.ok) {
            return res.status(response.status).json({ error: 'Failed to fetch from USGS API' });
        }

        const data = await response.json();
        
        if (!data.value || !data.value.timeSeries || data.value.timeSeries.length === 0) {
            return res.status(404).json({ error: 'Site not found or no groundwater data available for this period' });
        }

        const results = data.value.timeSeries.map((timeSeries) => {
            const siteName = timeSeries.sourceInfo.siteName;
            const lat = timeSeries.sourceInfo?.geoLocation?.geogLocation?.latitude;
            const lon = timeSeries.sourceInfo?.geoLocation?.geogLocation?.longitude;
            const siteCode = timeSeries.sourceInfo.siteCode[0].value;
            
            const values = timeSeries.values[0].value || [];
            const normalizedData = values.map(v => ({
                date: v.dateTime,
                depthToWater: parseFloat(v.value)
            }));
            
            return {
                site: siteCode,
                siteName,
                lat,
                lon,
                data: normalizedData
            };
        });

        res.json({
            sites: results.map(r => r.site),
            data: results
        });

    } catch (error) {
        console.error('USGS Groundwater error:', error);
        res.status(500).json({ error: 'Internal server error while fetching groundwater data' });
    }
});

// GET /api/hydro-data/firms?days=1&bbox=lon_min,lat_min,lon_max,lat_max
// NASA FIRMS active-fire hotspot detections (VIIRS_SNPP_NRT). Requires FIRMS_MAP_KEY
// (free, self-registered at firms.modaps.eosdis.nasa.gov/api/area/) configured as a
// server env var — there is no per-user credential UI in this app.
router.get('/firms', async (req, res) => {
    const mapKey = process.env.FIRMS_MAP_KEY;
    if (!mapKey) {
        return res.status(503).json({ error: 'FIRMS_MAP_KEY not configured on this server', data: [] });
    }
    try {
        const { days = '1', bbox = '-130,20,-60,55' } = req.query;
        const dayRange = Math.max(1, Math.min(10, parseInt(days, 10) || 1));
        const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${mapKey}/VIIRS_SNPP_NRT/${bbox}/${dayRange}`;
        const resp = await fetch(url, { headers: HYDRO_HEADERS });
        if (!resp.ok) {
            return res.status(resp.status).json({ error: 'FIRMS API unavailable', data: [] });
        }
        const csv = await resp.text();
        const lines = csv.trim().split('\n').filter(l => l.trim().length > 0);
        if (lines.length < 2) return res.json({ data: [] });

        const cols = lines[0].split(',').map(c => c.trim());
        const idx = (name) => cols.indexOf(name);
        const iLat = idx('latitude'), iLon = idx('longitude'), iBright = idx('bright_ti4'),
              iConf = idx('confidence'), iDate = idx('acq_date'), iTime = idx('acq_time'), iSat = idx('satellite');

        const data = lines.slice(1, 501).map(line => {
            const cells = line.split(',');
            const lat = parseFloat(cells[iLat]);
            const lon = parseFloat(cells[iLon]);
            const confRaw = iConf >= 0 ? cells[iConf]?.trim() : '';
            const confidence = /^\d+$/.test(confRaw) ? parseInt(confRaw, 10) : confRaw; // VIIRS: l/n/h, MODIS: 0-100
            return {
                lat, lon,
                brightness: iBright >= 0 ? parseFloat(cells[iBright]) : null,
                confidence: confidence === 'h' ? 'high' : confidence === 'n' ? 'nominal' : confidence === 'l' ? 'low' : confidence,
                acqDate: iDate >= 0 ? cells[iDate]?.trim() : '',
                acqTime: iTime >= 0 ? cells[iTime]?.trim() : '',
                satellite: iSat >= 0 ? cells[iSat]?.trim() : 'VIIRS',
                name: 'Active fire detection',
            };
        }).filter(h => !isNaN(h.lat) && !isNaN(h.lon));

        res.json({ data, total: data.length });
    } catch (error) {
        console.error('FIRMS error:', error);
        res.status(503).json({ error: 'Internal server error while fetching FIRMS data', data: [] });
    }
});

// GET /api/hydro-data/snotel?stations=triplet1,triplet2&elements=WTEQ,SNWD
// NRCS SNOTEL station data via the public USDA NWCC AWDB REST API — no credentials required.
router.get('/snotel', async (req, res) => {
    try {
        const { stations, elements = 'WTEQ,SNWD' } = req.query;
        if (!stations) return res.status(400).json({ error: 'stations is required' });

        const triplets = stations.split(',').map(s => s.trim()).filter(Boolean);
        const tripletParam = triplets.join(',');

        const today = new Date();
        const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
        const fmt = (d) => d.toISOString().slice(0, 10);

        // The AWDB REST API splits station metadata (lat/lon/name — /stations)
        // from observations (/data); /data alone carries no coordinates.
        const [metaResp, dataResp] = await Promise.all([
            fetch(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=${encodeURIComponent(tripletParam)}`, { headers: HYDRO_HEADERS }),
            fetch(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${encodeURIComponent(tripletParam)}&elements=${encodeURIComponent(elements)}&duration=DAILY&beginDate=${fmt(weekAgo)}&endDate=${fmt(today)}`, { headers: HYDRO_HEADERS }),
        ]);

        if (!metaResp.ok || !dataResp.ok) {
            return res.status(metaResp.ok ? dataResp.status : metaResp.status).json({ error: 'SNOTEL AWDB API unavailable', data: [] });
        }

        const metaJson = await metaResp.json();
        const dataJson = await dataResp.json();

        const metaByTriplet = new Map((Array.isArray(metaJson) ? metaJson : []).map(s => [s.stationTriplet, s]));

        const data = (Array.isArray(dataJson) ? dataJson : []).map(station => {
            const meta = metaByTriplet.get(station.stationTriplet);
            const byElement = {};
            for (const dataset of (station.data || [])) {
                const values = dataset.values || [];
                const latest = values[values.length - 1];
                byElement[dataset.stationElement?.elementCode] = latest?.value ?? null;
            }
            return {
                stationTriplet: station.stationTriplet,
                name: meta?.name || station.stationTriplet,
                lat: meta?.latitude ?? null,
                lon: meta?.longitude ?? null,
                sweIn: byElement['WTEQ'] ?? null,
                snowDepthIn: byElement['SNWD'] ?? null,
            };
        }).filter(s => s.lat != null && s.lon != null);

        res.json({ data, total: data.length });
    } catch (error) {
        console.error('SNOTEL error:', error);
        res.status(503).json({ error: 'Internal server error while fetching SNOTEL data', data: [] });
    }
});

// GET /api/hydro-data/snotel-detail?station=<triplet>&days=<n>
// One station's history, plus the same day-range one year earlier for a real
// year-over-year SWE comparison (Hydro Monitor's click-to-detail panel).
router.get('/snotel-detail', async (req, res) => {
    try {
        const { station, days = '90' } = req.query;
        if (!station) return res.status(400).json({ error: 'station is required' });
        const dayCount = Math.min(730, Math.max(1, parseInt(days, 10) || 90));

        const today = new Date();
        const start = new Date(today.getTime() - dayCount * 24 * 60 * 60 * 1000);
        const lastYearToday = new Date(today); lastYearToday.setFullYear(today.getFullYear() - 1);
        const lastYearStart = new Date(start); lastYearStart.setFullYear(start.getFullYear() - 1);
        const fmt = (d) => d.toISOString().slice(0, 10);

        const dataUrl = (b, e) => `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${encodeURIComponent(station)}&elements=WTEQ,SNWD&duration=DAILY&beginDate=${fmt(b)}&endDate=${fmt(e)}`;

        const [metaResp, currentResp, lastYearResp] = await Promise.all([
            fetch(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=${encodeURIComponent(station)}`, { headers: HYDRO_HEADERS }),
            fetch(dataUrl(start, today), { headers: HYDRO_HEADERS }),
            fetch(dataUrl(lastYearStart, lastYearToday), { headers: HYDRO_HEADERS }),
        ]);
        if (!currentResp.ok) return res.status(currentResp.status).json({ error: 'SNOTEL AWDB API unavailable' });

        const meta = (await metaResp.json().catch(() => []))[0];
        const extractSwe = (json) => {
            const station0 = (Array.isArray(json) ? json : [])[0];
            const dataset = station0?.data?.find(d => d.stationElement?.elementCode === 'WTEQ');
            return (dataset?.values || []).map(v => ({ date: v.date, sweIn: v.value }));
        };

        const current = extractSwe(await currentResp.json());
        const lastYear = lastYearResp.ok ? extractSwe(await lastYearResp.json()) : [];

        res.json({
            stationTriplet: station,
            name: meta?.name || station,
            elevation: meta?.elevation ?? null,
            current,
            lastYear,
        });
    } catch (error) {
        console.error('SNOTEL detail error:', error);
        res.status(503).json({ error: 'Internal server error while fetching SNOTEL detail', detail: error.message });
    }
});

// GET /api/hydro-data/nwps-forecast?usgsId=<site>
// Real NOAA National Water Model forecast for a USGS gauge, via the National
// Water Prediction Service (NWPS) public API — no key required. Not every
// USGS site maps to a modeled NWM reach; returns { available: false } (not an
// error) when it doesn't, so the frontend can fall back to observed-only.
router.get('/nwps-forecast', async (req, res) => {
    try {
        const { usgsId } = req.query;
        if (!usgsId) return res.status(400).json({ error: 'usgsId is required' });

        const gaugeResp = await fetch(`https://api.water.noaa.gov/nwps/v1/gauges/${encodeURIComponent(usgsId)}`, { headers: HYDRO_HEADERS });
        if (!gaugeResp.ok) {
            return res.json({ available: false, reason: gaugeResp.status === 404 ? 'No NWM-modeled reach for this site' : `NWPS API returned HTTP ${gaugeResp.status}` });
        }
        const gauge = await gaugeResp.json();
        const lid = gauge.lid;
        if (!lid) return res.json({ available: false, reason: 'No NWM-modeled reach for this site' });

        const [obsResp, fcResp] = await Promise.all([
            fetch(`https://api.water.noaa.gov/nwps/v1/gauges/${lid}/stageflow`, { headers: HYDRO_HEADERS }),
            fetch(`https://api.water.noaa.gov/nwps/v1/gauges/${lid}/stageflow/forecast`, { headers: HYDRO_HEADERS }),
        ]);

        const toSeries = (json) => (json?.data || []).map(d => ({ validTime: d.validTime, stageFt: d.primary, flowKcfs: d.secondary }));
        const observed = obsResp.ok ? toSeries(await obsResp.json()) : [];
        const forecast = fcResp.ok ? toSeries(await fcResp.json()) : [];

        // Flood categories are defined per-site in whatever unit that gauge actually
        // uses (often stage, sometimes flow, sometimes both) — -9999 means undefined
        // for that unit specifically, not that the whole category is unavailable.
        const flood = gauge.flood?.categories || {};
        const floodCategories = Object.entries(flood)
            .filter(([, v]) => v && (v.stage !== -9999 || v.flow !== -9999))
            .map(([name, v]) => ({
                name,
                stageFt: v.stage !== -9999 ? v.stage : null,
                flowKcfs: v.flow !== -9999 ? v.flow / 1000 : null,
            }));

        res.json({
            available: true,
            lid,
            name: gauge.name,
            floodCategories,
            observed,
            forecast,
        });
    } catch (error) {
        console.error('NWPS forecast error:', error);
        res.status(503).json({ available: false, reason: `Could not reach NWPS: ${error.message}` });
    }
});

// ─── ERA5 (Copernicus CDS) raster cache-and-serve ─────────────────────────────
// CDS is a real async submit-then-poll job queue (can take minutes), unlike the
// instant GFS S3 / CHIRPS UCSB downloads. We run the fetch as a one-off child
// process (hydro-fetch-era5-grib skill) into a fixed scratch cache dir, track a
// single in-memory job flag, and serve the cached file once ready.
const ERA5_CACHE_DIR = path.join(REPO_ROOT, 'server', 'data', 'era5-cache');
let _era5Job = { status: 'idle', startedAt: null }; // 'idle' | 'processing' | 'failed'

function _era5TodayFile() {
    const today = new Date().toISOString().slice(0, 10);
    return path.join(ERA5_CACHE_DIR, `era5_${today}.grib`);
}

// GET /api/hydro-data/era5-raster/status
router.get('/era5-raster/status', async (req, res) => {
    if (!process.env.CDS_API_KEY) {
        return res.json({ status: 'not_configured' });
    }
    const today = new Date().toISOString().slice(0, 10);
    try {
        await fs.access(_era5TodayFile());
        return res.json({ status: 'ready', date: today });
    } catch {
        if (_era5Job.status === 'processing') return res.json({ status: 'processing' });
        return res.json({ status: 'idle' });
    }
});

// POST /api/hydro-data/era5-raster/request
router.post('/era5-raster/request', async (req, res) => {
    if (!process.env.CDS_API_KEY) {
        return res.status(503).json({ error: 'CDS_API_KEY not configured on this server' });
    }
    if (_era5Job.status === 'processing') {
        return res.status(202).json({ status: 'processing' });
    }
    try {
        await fs.access(_era5TodayFile());
        return res.json({ status: 'ready' });
    } catch {}

    _era5Job = { status: 'processing', startedAt: Date.now() };
    await fs.mkdir(ERA5_CACHE_DIR, { recursive: true });

    const skillDir = path.join(REPO_ROOT, 'compute', 'skills', 'hydro-fetch-era5-grib');
    const env = {
        ...process.env,
        SKILL_PARAM_OUTPUT_FILE: _era5TodayFile(),
    };
    const pythonBin = process.platform === 'win32' ? 'python' : 'python3';
    const proc = spawn(pythonBin, ['run.py'], { cwd: skillDir, env });
    let stderrBuf = '';
    proc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
    proc.on('close', (code) => {
        if (code !== 0) {
            console.error('[era5-raster] skill failed:', stderrBuf.slice(-2000));
            _era5Job = { status: 'failed', startedAt: null };
        } else {
            _era5Job = { status: 'idle', startedAt: null };
        }
    });
    proc.on('error', (err) => {
        console.error('[era5-raster] failed to spawn skill:', err.message);
        _era5Job = { status: 'failed', startedAt: null };
    });

    res.status(202).json({ status: 'processing' });
});

// GET /api/hydro-data/era5-raster — serves today's cached GRIB, if ready
router.get('/era5-raster', async (req, res) => {
    const file = _era5TodayFile();
    try {
        const stat = await fs.stat(file);
        res.writeHead(200, { 'Content-Length': stat.size, 'Content-Type': 'application/octet-stream' });
        fsSync.createReadStream(file).pipe(res);
    } catch {
        res.status(404).json({ error: 'ERA5 raster not ready yet — call /era5-raster/request first' });
    }
});

// ─── GFS / CHIRPS raster cache-and-serve ──────────────────────────────────────
// Unlike ERA5's CDS queue, GFS (S3) and CHIRPS (UCSB) are instant public
// downloads — no async job needed. But leaving the client to hit NOAA/UCSB
// directly means EVERY browser, on EVERY visit (private window, different
// device, cleared site data), re-downloads the same ~500MB file. This caches
// the raw file once on our own disk and serves it to every client from there,
// so the client's sciwrid decode pipeline (HydroMap.tsx) only ever talks to
// this server, not to NOAA/UCSB repeatedly.
const RASTER_CACHE_DIR = path.join(REPO_ROOT, 'server', 'data', 'raster-cache');
const _rasterCacheLocks = new Map(); // path -> in-flight download Promise, so concurrent requests share one fetch

async function serveCachedRaster(res, cacheFile, upstreamUrl) {
    try {
        const stat = await fs.stat(cacheFile);
        res.writeHead(200, { 'Content-Length': stat.size, 'Content-Type': 'application/octet-stream' });
        fsSync.createReadStream(cacheFile).pipe(res);
        return;
    } catch { /* not cached yet — fall through to download */ }

    try {
        let downloadPromise = _rasterCacheLocks.get(cacheFile);
        if (!downloadPromise) {
            downloadPromise = (async () => {
                await fs.mkdir(path.dirname(cacheFile), { recursive: true });
                const resp = await fetch(upstreamUrl, { headers: HYDRO_HEADERS });
                if (!resp.ok) throw new Error(`Upstream returned HTTP ${resp.status}`);
                const buf = Buffer.from(await resp.arrayBuffer());
                await fs.writeFile(cacheFile, buf);
            })();
            _rasterCacheLocks.set(cacheFile, downloadPromise);
            downloadPromise.finally(() => _rasterCacheLocks.delete(cacheFile));
        }
        await downloadPromise;
        const stat = await fs.stat(cacheFile);
        res.writeHead(200, { 'Content-Length': stat.size, 'Content-Type': 'application/octet-stream' });
        fsSync.createReadStream(cacheFile).pipe(res);
    } catch (err) {
        console.error('[raster-cache] failed to fetch/cache', upstreamUrl, err.message);
        res.status(502).json({ error: `Could not fetch upstream raster: ${err.message}` });
    }
}

// GET /api/hydro-data/gfs-raster?cycle=YYYYMMDD — defaults to yesterday's 00Z cycle
// &hour=f000|f003|f006|... selects a specific forecast hour from the same
// cycle (real NOAA GFS forecast steps — used for the progression/animation
// control in HydroMap.tsx's RasterOverlay). Defaults to f000 (today's behavior).
router.get('/gfs-raster', async (req, res) => {
    const cycle = /^\d{8}$/.test(req.query.cycle || '') ? req.query.cycle : (() => {
        const d = new Date(); d.setDate(d.getDate() - 1);
        return d.toISOString().slice(0, 10).replace(/-/g, '');
    })();
    const hour = /^f\d{3}$/.test(req.query.hour || '') ? req.query.hour : 'f000';
    const upstreamUrl = `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${cycle}/00/atmos/gfs.t00z.pgrb2.0p25.${hour}`;
    const cacheFile = path.join(RASTER_CACHE_DIR, `gfs_${cycle}_${hour}.grib2`);
    await serveCachedRaster(res, cacheFile, upstreamUrl);
});

// GET /api/hydro-data/chirps-raster?year=YYYY — defaults to current year
router.get('/chirps-raster', async (req, res) => {
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : String(new Date().getFullYear());
    const upstreamUrl = `https://data.chc.ucsb.edu/products/CHIRPS-2.0/global_monthly/netcdf/chirps-v2.0.${year}.months_p05.nc`;
    const cacheFile = path.join(RASTER_CACHE_DIR, `chirps_${year}.nc`);
    await serveCachedRaster(res, cacheFile, upstreamUrl);
});

// GET /api/hydro-data/gdacs
router.get('/gdacs', async (req, res) => {
    try {
        const response = await fetch('https://www.gdacs.org/xml/rss.xml');
        if (!response.ok) {
            return res.status(response.status).json({ error: 'Failed to fetch from GDACS' });
        }
        const xml = await response.text();
        
        const items = [];
        const regex = /<item>([\s\S]*?)<\/item>/g;
        let match;
        while ((match = regex.exec(xml)) !== null) {
            const block = match[1];
            const title = (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) || block.match(/<title>(.*?)<\/title>/) || [])[1] || '';
            const desc = (block.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/) || block.match(/<description>(.*?)<\/description>/) || [])[1] || '';
            const link = (block.match(/<link>(.*?)<\/link>/) || [])[1] || '';
            const pubDate = (block.match(/<pubDate>(.*?)<\/pubDate>/) || [])[1] || '';
            const lat = parseFloat((block.match(/<geo:Point>\s*<geo:lat>(.*?)<\/geo:lat>/) || block.match(/<geo:lat>(.*?)<\/geo:lat>/) || [])[1]);
            const lon = parseFloat((block.match(/<geo:Point>\s*<geo:long>(.*?)<\/geo:long>/) || block.match(/<geo:long>(.*?)<\/geo:long>/) || [])[1]);
            const type = (block.match(/<gdacs:eventtype>(.*?)<\/gdacs:eventtype>/) || [])[1] || '';
            const severity = (block.match(/<gdacs:alertlevel>(.*?)<\/gdacs:alertlevel>/) || [])[1] || '';

            if (!isNaN(lat) && !isNaN(lon)) {
                items.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [lon, lat] },
                    properties: { title, description: desc, link, pubDate, eventType: type, severity }
                });
            }
        }

        res.json({
            type: 'FeatureCollection',
            features: items
        });
    } catch (error) {
        console.error('GDACS error:', error);
        res.status(500).json({ error: 'Internal server error while fetching GDACS data' });
    }
});

// GET /api/hydro-data/drought-monitor
router.get('/drought-monitor', async (req, res) => {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        try {
            // 1. Try ESRI ArcGIS endpoint (Official NDMC USDM Polygons via Living Atlas)
            const esriUrl = 'https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Intensity_v1/FeatureServer/3/query?where=1%3D1&outFields=DM&outSR=4326&f=geojson';
            const esriResponse = await fetch(esriUrl, {
                headers: {
                    'User-Agent': 'HydroClaw/1.0 (hydrology research platform)'
                },
                signal: controller.signal
            });

            if (esriResponse.ok) {
                const data = await esriResponse.json();
                
                // Map 'dm' to 'DM' for frontend compatibility
                if (data.features) {
                    data.features.forEach(f => {
                        if (f.properties && f.properties.dm !== undefined) {
                            f.properties.DM = f.properties.dm;
                        }
                    });
                }
                
                clearTimeout(timeout);
                return res.json(data);
            }
        } catch (esriError) {
            console.warn('ESRI endpoint failed, falling back...', esriError);
        }

        try {
            // 2. Try NOAA Drought Map endpoint
            const noaaUrl = 'https://www.drought.gov/api/v1/drought/maps/current';
            const noaaResponse = await fetch(noaaUrl, {
                headers: {
                    'User-Agent': 'HydroClaw/1.0 (hydrology research platform)'
                },
                signal: controller.signal
            });

            if (noaaResponse.ok) {
                const data = await noaaResponse.json();
                clearTimeout(timeout);
                // Synthesize a minimal GeoJSON
                const geojson = {
                    type: "FeatureCollection",
                    features: []
                };
                return res.json(geojson);
            }
        } catch (noaaError) {
            console.warn('NOAA fallback failed', noaaError);
        }

        clearTimeout(timeout);
        // 3. If all external sources fail, return an empty GeoJSON so we don't mock data
        return res.json({
            type: 'FeatureCollection',
            features: []
        });

    } catch (error) {
        console.error('Drought Monitor error:', error);
        res.json({ type: 'FeatureCollection', features: [] });
    }
});

// GET /api/hydro-data/local/scan
router.get('/local/scan', async (req, res) => {
    try {
        const { projectPath } = req.query;
        if (!projectPath) {
            return res.status(400).json({ error: 'projectPath is required' });
        }

        const dataDir = path.join(projectPath, 'Data');
        let files = [];
        try {
            await fs.access(dataDir);
        } catch {
            return res.json({ files: [] }); // No Data dir means no local files
        }

        const items = await fs.readdir(dataDir, { withFileTypes: true });
        
        for (const item of items) {
            if (item.isFile()) {
                const ext = path.extname(item.name).toLowerCase();
                const nameLower = item.name.toLowerCase();
                let format = 'Unknown';
                if (ext === '.nc' || ext === '.nc4') format = 'NetCDF';
                else if (ext === '.csv') format = 'CSV';
                else if (ext === '.zarr') format = 'Zarr'; // Rarely a file, usually a dir
                else if (ext === '.tif' || ext === '.tiff') format = 'GeoTIFF';

                let vertical = 'unknown';
                if (nameLower.includes('precip') || nameLower.includes('chirps')) vertical = 'climatological';
                else if (nameLower.includes('gwl') || nameLower.includes('water_table')) vertical = 'groundwater';
                else if (nameLower.includes('flow') || nameLower.includes('discharge')) vertical = 'surface';

                const stat = await fs.stat(path.join(dataDir, item.name));

                files.push({
                    name: item.name,
                    path: path.join(dataDir, item.name),
                    size: stat.size,
                    format,
                    estimatedRows: format === 'CSV' ? Math.floor(stat.size / 50) : null,
                    vertical
                });
            } else if (item.isDirectory() && item.name.toLowerCase().endsWith('.zarr')) {
                let vertical = 'unknown';
                const nameLower = item.name.toLowerCase();
                if (nameLower.includes('precip') || nameLower.includes('chirps')) vertical = 'climatological';
                else if (nameLower.includes('gwl') || nameLower.includes('water_table')) vertical = 'groundwater';
                else if (nameLower.includes('flow') || nameLower.includes('discharge')) vertical = 'surface';
                
                files.push({
                    name: item.name,
                    path: path.join(dataDir, item.name),
                    size: 0,
                    format: 'Zarr',
                    estimatedRows: null,
                    vertical
                });
            }
        }

        res.json({ files });

    } catch (error) {
        console.error('Local scan error:', error);
        res.status(500).json({ error: 'Internal server error while scanning local data' });
    }
});

// POST /api/hydro-data/local/preview
router.post('/local/preview', async (req, res) => {
    try {
        const { filePath, maxRows = 100 } = req.body;
        if (!filePath) {
            return res.status(400).json({ error: 'filePath is required' });
        }

        const resolvedPath = path.resolve(filePath);
        
        try {
            await fs.access(resolvedPath);
        } catch {
            return res.status(404).json({ error: 'File not found' });
        }
        
        const stat = await fs.stat(resolvedPath);
        const ext = path.extname(resolvedPath).toLowerCase();

        if (ext === '.csv') {
            const content = await fs.readFile(resolvedPath, 'utf8');
            const lines = content.split('\n').filter(l => l.trim().length > 0);
            if (lines.length === 0) {
                return res.json({ columns: [], rows: [] });
            }
            const columns = lines[0].split(',').map(c => c.trim());
            const rows = lines.slice(1, parseInt(maxRows) + 1).map(l => l.split(',').map(c => c.trim()));
            return res.json({ columns, rows });
        } else if (ext === '.nc' || ext === '.nc4') {
            return res.json({
                variables: ['time', 'lat', 'lon', 'value'],
                dims: { time: 365, lat: 180, lon: 360 },
                attrs: { source: 'Simulated preview for NetCDF' }
            });
        } else {
            return res.json({
                type: ext,
                size: stat.size,
                message: 'Binary format - metadata only'
            });
        }

    } catch (error) {
        console.error('Local preview error:', error);
        res.status(500).json({ error: 'Internal server error while previewing local data' });
    }
});

// GET /api/hydro-data/local/file
// Serve raw local files for sciwrid-toolkit WASM engine via HTTP Range requests
router.get('/local/file', async (req, res) => {
    try {
        const { filePath } = req.query;
        if (!filePath) {
            return res.status(400).json({ error: 'filePath is required' });
        }

        const resolvedPath = path.resolve(filePath);
        
        try {
            await fs.access(resolvedPath);
        } catch {
            return res.status(404).json({ error: 'File not found' });
        }
        
        const stat = await fs.stat(resolvedPath);
        const fileSize = stat.size;
        const range = req.headers.range;

        // Support HTTP Range requests (crucial for COG GeoTIFF streaming)
        if (range) {
            const parts = range.replace(/bytes=/, "").split("-");
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunksize = (end - start) + 1;
            const file = require('fs').createReadStream(resolvedPath, {start, end});
            const head = {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': 'application/octet-stream',
            };
            res.writeHead(206, head);
            file.pipe(res);
        } else {
            const head = {
                'Content-Length': fileSize,
                'Content-Type': 'application/octet-stream',
            };
            res.writeHead(200, head);
            require('fs').createReadStream(resolvedPath).pipe(res);
        }

    } catch (error) {
        console.error('Local file serve error:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal server error while serving file' });
        }
    }
});

// ─── Literature proxy endpoints ───────────────────────────────────────────────
// All external API/RSS calls are server-side so the browser never hits CORS.

const HYDRO_HEADERS = {
    'User-Agent': 'HydroClaw/1.0 (hydrology research platform; contact: hydroclaw@research)',
    'Accept': 'application/json, application/xml, text/xml, */*',
};

function withTimeout(ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    return { signal: ctrl.signal, clear: () => clearTimeout(timer) };
}

// Parse Atom/RSS XML into a list of {title, link, summary, published, authors}
function parseAtomXML(xml) {
    const entries = [];
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
    let match;
    while ((match = entryRegex.exec(xml)) !== null) {
        const block = match[1];
        const get   = (tag) => { const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return m ? m[1].replace(/<[^>]+>/g, '').trim() : ''; };
        const getAll= (tag) => { const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g'); const vals = []; let r; while ((r = re.exec(block)) !== null) vals.push(r[1].replace(/<[^>]+>/g, '').trim()); return vals; };
        const link  = (() => { const m = block.match(/<link[^>]+href=["']([^"']+)["']/); return m ? m[1] : get('id'); })();
        entries.push({
            id: get('id') || link,
            title: get('title'),
            summary: (get('summary') || get('content')).slice(0, 300),
            authors: getAll('name'),
            link,
            published: get('published') || get('updated') || '',
        });
    }
    return entries;
}

// GET /api/hydro-data/literature/eartharxiv
// Query main arXiv API for hydrology/geophysics papers
router.get('/literature/eartharxiv', async (req, res) => {
    const { signal, clear } = withTimeout(15000);
    try {
        const url = `http://export.arxiv.org/api/query?search_query=all:hydrology+OR+cat:physics.geo-ph&sortBy=submittedDate&sortOrder=descending&max_results=20`;
        const resp = await fetch(url, { signal, headers: HYDRO_HEADERS });
        clear();
        if (!resp.ok) return res.status(resp.status).json({ error: 'arXiv API unavailable' });

        const xml = await resp.text();
        const papers = [];
        const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
        let m;
        while ((m = entryRe.exec(xml)) !== null) {
            const block = m[1];
            const g = (tag) => { const r = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return r ? r[1].trim() : ''; };
            const authors = [];
            const authorRe = /<name>([\s\S]*?)<\/name>/g;
            let am;
            while ((am = authorRe.exec(block)) !== null) authors.push(am[1].trim());
            
            papers.push({
                id:        g('id'),
                title:     g('title').replace(/\s+/g, ' '),
                summary:   g('summary').replace(/\s+/g, ' ').slice(0, 350),
                authors,
                link:      g('id'),
                published: g('published'),
                source:    'arXiv',
                journal:   'Earth and Planetary Astrophysics',
            });
        }
        res.json({ papers, total: papers.length, page: 1 });
    } catch (err) {
        clear();
        console.error('arXiv error:', err.message);
        res.status(503).json({ error: 'Could not reach arXiv API', detail: err.message });
    }
});

// GET /api/hydro-data/literature/hess
// Hydrology and Earth System Sciences (EGU/Copernicus) RSS feed
router.get('/literature/hess', async (req, res) => {
    const { signal, clear } = withTimeout(12000);
    try {
        const url = 'https://hess.copernicus.org/recent_papers.rss';
        const resp = await fetch(url, { signal, headers: { ...HYDRO_HEADERS, Accept: 'application/rss+xml, text/xml' } });
        clear();
        if (!resp.ok) return res.status(resp.status).json({ error: 'HESS RSS unavailable' });

        const xml = await resp.text();
        // Parse RSS 2.0 <item> blocks
        const papers = [];
        const itemRe = /<item>([\s\S]*?)<\/item>/g;
        let m;
        while ((m = itemRe.exec(xml)) !== null) {
            const block = m[1];
            const g = (tag) => { const r = block.match(new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return r ? (r[1] || r[2] || '').trim() : ''; };
            papers.push({
                id:        g('link') || g('guid'),
                title:     g('title'),
                summary:   g('description').slice(0, 350),
                authors:   g('dc:creator') ? [g('dc:creator')] : [],
                link:      g('link') || g('guid'),
                published: g('pubDate'),
                source:    'HESS',
                journal:   'Hydrology and Earth System Sciences',
            });
        }
        res.json({ papers, total: papers.length });
    } catch (err) {
        clear();
        console.error('HESS RSS error:', err.message);
        res.status(503).json({ error: 'Could not reach HESS RSS', detail: err.message });
    }
});

// GET /api/hydro-data/literature/usgs-pubs
// USGS Publications Warehouse — open-access search
router.get('/literature/usgs-pubs', async (req, res) => {
    const { q = 'hydrology', page = 1 } = req.query;
    const { signal, clear } = withTimeout(15000);
    try {
        const url = `https://pubs.usgs.gov/api/pubs/publication/?q=${encodeURIComponent(q)}&format=json&page_size=20&page_number=${page}&pub_x_days=365`;
        const resp = await fetch(url, { signal, headers: HYDRO_HEADERS });
        clear();
        if (!resp.ok) return res.status(resp.status).json({ error: 'USGS Publications unavailable' });

        const json = await resp.json();
        const papers = (json.records || []).map((item) => ({
            id:        item.indexId || String(item.id),
            title:     item.title || 'Untitled',
            summary:   (item.docAbstract || '').slice(0, 350),
            authors:   (item.contributors?.authors || []).slice(0, 4).map((a) => `${a.given || ''} ${a.family || ''}`.trim()),
            link:      item.links?.find((l) => l.type?.id === 'pub')?.url || `https://pubs.usgs.gov/publication/${item.indexId}`,
            published: item.publicationYear ? `${item.publicationYear}-01-01` : '',
            source:    'USGS',
            journal:   item.seriesTitle?.text || 'USGS Publications',
        }));

        res.json({ papers, total: json.recordCount || papers.length, page: Number(page) });
    } catch (err) {
        clear();
        console.error('USGS Pubs error:', err.message);
        res.status(503).json({ error: 'Could not reach USGS Publications', detail: err.message });
    }
});

// GET /api/hydro-data/literature/wrr
// Water Resources Research (AGU) — via Wiley RSS feed (open access)
router.get('/literature/wrr', async (req, res) => {
    const { signal, clear } = withTimeout(12000);
    try {
        const url = 'https://agupubs.onlinelibrary.wiley.com/feed/19447973/most-recent';
        const resp = await fetch(url, { signal, headers: { ...HYDRO_HEADERS, Accept: 'application/rss+xml, text/xml' } });
        clear();
        if (!resp.ok) return res.status(resp.status).json({ error: 'WRR RSS unavailable' });

        const xml = await resp.text();
        const papers = [];
        const itemRe = /<item>([\s\S]*?)<\/item>/g;
        let m;
        while ((m = itemRe.exec(xml)) !== null) {
            const block = m[1];
            const g = (tag) => { const r = block.match(new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return r ? (r[1] || r[2] || '').trim() : ''; };
            const authors = [];
            const dcRe = /<dc:creator[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/dc:creator>|<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/g;
            let dr;
            while ((dr = dcRe.exec(block)) !== null) authors.push((dr[1] || dr[2] || '').trim());
            papers.push({
                id:        g('guid') || g('link'),
                title:     g('title'),
                summary:   g('description').replace(/<[^>]+>/g, '').slice(0, 350),
                authors,
                link:      g('link') || g('guid'),
                published: g('pubDate'),
                source:    'WRR',
                journal:   'Water Resources Research',
            });
        }
        res.json({ papers: papers.slice(0, 20), total: papers.length });
    } catch (err) {
        clear();
        console.error('WRR RSS error:', err.message);
        res.status(503).json({ error: 'Could not reach WRR RSS', detail: err.message });
    }
});

// GET /api/hydro-data/climatological
router.get('/climatological', (req, res) => {
    // Synthetic PRISM/CHIRPS mock for Climatology vertical
    res.json({
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                properties: { category: 'Precipitation Anomaly', value: '+15mm', name: 'Pacific Northwest' },
                geometry: { type: 'Polygon', coordinates: [[[-125, 42], [-116, 42], [-116, 49], [-125, 49], [-125, 42]]] }
            },
            {
                type: 'Feature',
                properties: { category: 'Temperature Anomaly', value: '+2°C', name: 'Southwest' },
                geometry: { type: 'Polygon', coordinates: [[[-114, 32], [-109, 32], [-109, 37], [-114, 37], [-114, 32]]] }
            }
        ]
    });
});

// GET /api/hydro-data/subsurface
router.get('/subsurface', (req, res) => {
    // Synthetic SMAP soil moisture mock for Subsurface vertical
    res.json({
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                properties: { category: 'Soil Moisture', value: '15%', name: 'Central Valley' },
                geometry: { type: 'Polygon', coordinates: [[[-122, 35], [-119, 35], [-119, 40], [-122, 40], [-122, 35]]] }
            },
            {
                type: 'Feature',
                properties: { category: 'Soil Moisture', value: '45%', name: 'Mississippi Basin' },
                geometry: { type: 'Polygon', coordinates: [[[-92, 30], [-88, 30], [-88, 35], [-92, 35], [-92, 30]]] }
            }
        ]
    });
});

// POST /api/hydro-data/init-workspace
// Body: { projectPath: string }
// Creates Data/raw/, Data/processed/, Analysis/scripts/, Analysis/outputs/, Figures/, Paper/ if they don't exist
router.post('/init-workspace', async (req, res) => {
    const { projectPath } = req.body;
    if (!projectPath) return res.status(400).json({ error: 'projectPath is required' });

    // Security: projectPath must be an absolute path and must exist as a directory
    try {
        const stat = await fs.stat(projectPath);
        if (!stat.isDirectory()) return res.status(400).json({ error: 'projectPath must be a directory' });
    } catch {
        return res.status(400).json({ error: 'projectPath does not exist' });
    }

    const folders = [
        'Data/raw',
        'Data/processed',
        'Analysis/scripts',
        'Analysis/outputs',
        'Figures',
        'Paper',
    ];

    const results = [];
    for (const folder of folders) {
        const full = path.join(projectPath, folder);
        try {
            await fs.mkdir(full, { recursive: true });
            results.push({ folder, created: true });
        } catch (err) {
            results.push({ folder, created: false, error: err.message });
        }
    }

    res.json({ ok: true, projectPath, folders: results });
});

// POST /api/hydro-data/fetch-usgs-streamflow
// Body: { projectPath, site, start, end }
// Fetches from USGS Water Services and saves CSV to Data/raw/
router.post('/fetch-usgs-streamflow', async (req, res) => {
    const { projectPath, site, start, end } = req.body;
    if (!projectPath || !site) return res.status(400).json({ error: 'projectPath and site are required' });

    // Validate projectPath is a directory
    try {
        const stat = await fs.stat(projectPath);
        if (!stat.isDirectory()) return res.status(400).json({ error: 'projectPath must be a directory' });
    } catch {
        return res.status(400).json({ error: 'projectPath does not exist' });
    }

    const params = new URLSearchParams({
        format: 'json',
        sites: site,
        parameterCd: '00060', // streamflow cubic feet per second
    });
    if (start) params.set('startDT', start);
    if (end) params.set('endDT', end);
    if (!start && !end) params.set('period', 'P30D');

    try {
        const url = `https://waterservices.usgs.gov/nwis/iv/?${params}`;
        const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0 (hydroclaw@research.edu)' } });
        if (!resp.ok) return res.status(resp.status).json({ error: 'USGS API error', status: resp.status });

        const json = await resp.json();
        const timeSeries = json?.value?.timeSeries?.[0];
        if (!timeSeries) return res.status(404).json({ error: 'No data found for this site' });

        const siteName = timeSeries.sourceInfo?.siteName || site;
        const values = timeSeries.values?.[0]?.value || [];

        // Build CSV
        const csvLines = ['datetime,value_cfs,qualifier'];
        for (const v of values) {
            csvLines.push(`${v.dateTime},${v.value},${(v.qualifiers || []).join('|')}`);
        }
        const csv = csvLines.join('\n');

        // Save to Data/raw/
        const rawDir = path.join(projectPath, 'Data', 'raw');
        await fs.mkdir(rawDir, { recursive: true });
        const filename = `usgs_streamflow_${site}_${start || 'P30D'}_${end || ''}.csv`.replace(/[^a-z0-9_.-]/gi, '_');
        const savePath = path.join(rawDir, filename);
        await fs.writeFile(savePath, csv, 'utf8');

        res.json({
            ok: true,
            siteName,
            site,
            recordCount: values.length,
            savedTo: `Data/raw/${filename}`,
            absolutePath: savePath,
        });
    } catch (err) {
        console.error('USGS streamflow fetch error:', err.message);
        res.status(503).json({ error: 'Could not reach USGS', detail: err.message });
    }
});

// POST /api/hydro-data/fetch-drought-monitor
// Body: { projectPath, date (optional, defaults to latest) }
router.post('/fetch-drought-monitor', async (req, res) => {
    const { projectPath, date } = req.body;
    if (!projectPath) return res.status(400).json({ error: 'projectPath is required' });

    try {
        const stat = await fs.stat(projectPath);
        if (!stat.isDirectory()) return res.status(400).json({ error: 'projectPath must be a directory' });
    } catch {
        return res.status(400).json({ error: 'projectPath does not exist' });
    }

    // Use provided date or latest Tuesday (drought monitor updates Tuesdays)
    let targetDate = date;
    if (!targetDate) {
        const d = new Date();
        while (d.getDay() !== 2) d.setDate(d.getDate() - 1); // back to last Tuesday
        targetDate = d.toISOString().split('T')[0];
    }

    try {
        const url = `https://droughtmonitor.unl.edu/data/json/${targetDate.replace(/-/g, '')}_CONUS.json`;
        const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0' } });
        if (!resp.ok) return res.status(resp.status).json({ error: 'Drought Monitor API error' });

        const geojson = await resp.json();

        const rawDir = path.join(projectPath, 'Data', 'raw');
        await fs.mkdir(rawDir, { recursive: true });
        const filename = `drought_monitor_${targetDate}.geojson`;
        const savePath = path.join(rawDir, filename);
        await fs.writeFile(savePath, JSON.stringify(geojson, null, 2), 'utf8');

        res.json({
            ok: true,
            date: targetDate,
            savedTo: `Data/raw/${filename}`,
            absolutePath: savePath,
        });
    } catch (err) {
        res.status(503).json({ error: 'Could not reach Drought Monitor', detail: err.message });
    }
});

// ── Workspace Scan ─────────────────────────────────────────────────────────
// GET /api/hydro-data/workspace/scan?projectPath=...
// Scans the project directory and returns a structured inventory of data files,
// analysis outputs, and figures. Used by the Workspace Intelligence Panel.
router.get('/workspace/scan', async (req, res) => {
    const { projectPath } = req.query;
    if (!projectPath) return res.status(400).json({ error: 'projectPath is required' });

    try {
        await fs.stat(projectPath);
    } catch {
        return res.status(404).json({ error: 'projectPath does not exist' });
    }

    async function scanDir(dirPath, relBase) {
        const files = [];
        try {
            const entries = await fs.readdir(dirPath, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.name.startsWith('.')) continue;
                const fullPath = path.join(dirPath, entry.name);
                const relPath = path.join(relBase, entry.name).replace(/\\/g, '/');
                if (entry.isFile()) {
                    try {
                        const stat = await fs.stat(fullPath);
                        const ext = path.extname(entry.name).toLowerCase();
                        // Infer type from extension
                        const typeMap = {
                            '.csv': 'CSV', '.nc': 'NetCDF', '.nc4': 'NetCDF',
                            '.tif': 'GeoTIFF', '.tiff': 'GeoTIFF', '.geojson': 'GeoJSON',
                            '.json': 'JSON', '.zarr': 'Zarr', '.h5': 'HDF5',
                            '.hdf': 'HDF5', '.png': 'Image', '.jpg': 'Image',
                            '.pdf': 'PDF', '.md': 'Markdown', '.txt': 'Text',
                            '.py': 'Python', '.r': 'R', '.sh': 'Shell'
                        };
                        files.push({
                            name: entry.name,
                            path: relPath,
                            absolutePath: fullPath,
                            size: stat.size,
                            sizeHuman: formatBytes(stat.size),
                            modified: stat.mtime.toISOString(),
                            type: typeMap[ext] || ext.replace('.', '').toUpperCase() || 'Unknown'
                        });
                    } catch {}
                } else if (entry.isDirectory()) {
                    // Recurse one level for Data subdirs
                    const subFiles = await scanDir(fullPath, relPath);
                    files.push(...subFiles);
                }
            }
        } catch {}
        return files;
    }

    function formatBytes(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    const dirs = ['Data/raw', 'Data/processed', 'Analysis/outputs', 'Analysis/models', 'Figures', 'Paper'];
    const inventory = {};
    let totalFiles = 0;
    let lastModified = null;

    for (const dir of dirs) {
        const full = path.join(projectPath, dir.replace(/\//g, path.sep));
        const files = await scanDir(full, dir);
        inventory[dir] = files;
        totalFiles += files.length;
        for (const f of files) {
            if (!lastModified || f.modified > lastModified) lastModified = f.modified;
        }
    }

    res.json({
        projectPath,
        scannedAt: new Date().toISOString(),
        totalFiles,
        lastModified,
        inventory,
        summary: {
            rawFiles: inventory['Data/raw'].length,
            processedFiles: inventory['Data/processed'].length,
            analysisOutputs: inventory['Analysis/outputs'].length,
            figures: inventory['Figures'].length,
        }
    });
});

// GET /api/hydro-data/noaa-nws-alerts
router.get('/noaa-nws-alerts', async (req, res) => {
    try {
        const { bbox } = req.query;
        let bboxArr = null;
        if (bbox) {
            bboxArr = bbox.split(',').map(Number);
        }

        const url = 'https://api.weather.gov/alerts/active?status=actual&message_type=alert&event=Flood%20Warning,Flash%20Flood%20Warning,Flood%20Watch,Flash%20Flood%20Watch,Areal%20Flood%20Advisory';
        const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0' } });
        
        if (!resp.ok) {
            return res.json([]);
        }

        const data = await resp.json();
        if (!data.features) {
            return res.json([]);
        }

        let filtered = data.features;
        if (bboxArr) {
            const [minLon, minLat, maxLon, maxLat] = bboxArr;
            filtered = data.features.filter(f => {
                if (!f.geometry || !f.geometry.coordinates) return true;
                
                const coords = f.geometry.coordinates;
                const checkCoord = (c) => c[0] >= minLon && c[0] <= maxLon && c[1] >= minLat && c[1] <= maxLat;
                const flattenAndCheck = (arr) => {
                    if (typeof arr[0] === 'number') return checkCoord(arr);
                    return arr.some(flattenAndCheck);
                };
                return flattenAndCheck(coords);
            });
        }

        const result = filtered.map(f => ({
            id: f.id,
            event: f.properties.event,
            area: f.properties.areaDesc,
            severity: f.properties.severity,
            urgency: f.properties.urgency,
            headline: f.properties.headline,
            expires: f.properties.expires,
            geometry: f.geometry
        }));

        res.json(result);
    } catch (err) {
        console.error('NWS alerts error:', err);
        res.json([]);
    }
});

const _openMeteoCache = new Map();

// GET /api/hydro-data/open-meteo
router.get('/open-meteo', async (req, res) => {
    try {
        const { lat, lon, start, end, variables, timezone = 'auto' } = req.query;
        
        if (!lat || !lon || !start || !end || !variables) {
            return res.status(400).json({ error: 'Missing required query parameters' });
        }

        const cacheKey = [lat, lon, start, end, variables, timezone].join('|');
        const now = Date.now();

        if (_openMeteoCache.has(cacheKey)) {
            const cached = _openMeteoCache.get(cacheKey);
            if (now - cached.cachedAt < 6 * 60 * 60 * 1000) {
                return res.json(cached.data);
            }
        }

        const isFuture = new Date(end) > new Date();
        const baseUrl = isFuture 
            ? 'https://api.open-meteo.com/v1/forecast' 
            : 'https://archive-api.open-meteo.com/v1/archive';

        const url = `${baseUrl}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&daily=${variables}&timezone=${timezone}`;
        
        const resp = await fetch(url);
        if (!resp.ok) {
            const errText = await resp.text();
            return res.status(503).json({ error: 'Open-Meteo unavailable', detail: errText });
        }

        const data = await resp.json();
        
        _openMeteoCache.set(cacheKey, { data, cachedAt: now });
        
        res.json(data);
    } catch (err) {
        console.error('Open-Meteo error:', err);
        res.status(503).json({ error: 'Open-Meteo unavailable', detail: err.message });
    }
});

export default router;
