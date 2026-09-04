import express from 'express';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';

const router = express.Router();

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
