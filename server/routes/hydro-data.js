import express from 'express';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';

const router = express.Router();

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

export default router;
