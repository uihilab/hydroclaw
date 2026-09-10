import express from 'express';
import fetch from 'node-fetch';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runSingleTurn } from '../utils/llmSingleTurn.js';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// In-memory cache to avoid hammering external APIs
const _cache = new Map();
const ttl = (ms) => (url, data) => _cache.set(url, { data, at: Date.now(), ms });
const cached = (url) => {
    const c = _cache.get(url);
    return c && (Date.now() - c.at < c.ms) ? c.data : null;
};

async function fetchCached(url, maxAgeMs, opts = {}) {
    const hit = cached(url);
    if (hit) return hit;
    const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0' }, ...opts });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    const data = resp.headers.get('content-type')?.includes('json') ? await resp.json() : await resp.text();
    _cache.set(url, { data, at: Date.now(), ms: maxAgeMs });
    return data;
}

// GET /api/hydro-intelligence/global-brief
// Returns ENSO phase + top GDACS events
router.get('/global-brief', async (req, res) => {
    let enso = { phase: 'Neutral', magnitude: 'Unknown', source: 'unavailable' };
    try {
        const text = await fetchCached(
            'https://www.cpc.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc.txt',
            6 * 3600 * 1000
        );
        const firstPara = String(text).split('\n\n')[0] || String(text);
        if (firstPara.match(/La Niña/i) || firstPara.match(/La Nina/i)) enso.phase = 'La Niña';
        else if (firstPara.match(/El Niño/i) || firstPara.match(/El Nino/i)) enso.phase = 'El Niño';
        enso.source = 'NOAA CPC';
    } catch (err) {
        console.error('ENSO fetch error:', err.message);
    }

    // Use GDACS GeoJSON API — has country, lat, lon, alertlevel, population
    let activeEvents = [];
    try {
        const geojson = await fetchCached('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH', 6 * 3600 * 1000);
        const features = geojson?.features || [];
        const sev = { Red: 3, Orange: 2, Green: 1 };
        activeEvents = features
            .sort((a, b) => (sev[b.properties?.alertlevel] || 0) - (sev[a.properties?.alertlevel] || 0))
            .slice(0, 5)
            .map(f => ({
                title: f.properties?.name || f.properties?.eventname || 'Unknown event',
                description: f.properties?.description || '',
                severity: f.properties?.alertlevel || 'Green',
                country: f.properties?.country || f.properties?.countryname || '',
                eventType: f.properties?.eventtype || '',
                alertScore: f.properties?.alertscore ?? 0,
            }));
    } catch (err) {
        console.error('GDACS GeoJSON fetch error:', err.message);
        // Fallback to RSS
        try {
            const xml = await fetchCached('https://www.gdacs.org/xml/rss.xml', 3 * 3600 * 1000);
            const items = [];
            const itemRegex = /<item>[\s\S]*?<\/item>/g;
            let match;
            while ((match = itemRegex.exec(String(xml))) !== null) {
                const x = match[0];
                const title = /<title>(.*?)<\/title>/.exec(x)?.[1] || '';
                const severity = /<gdacs:alertlevel>(.*?)<\/gdacs:alertlevel>/.exec(x)?.[1] || 'Green';
                const country = /<gdacs:country>(.*?)<\/gdacs:country>/.exec(x)?.[1] || '';
                const eventtype = /<gdacs:eventtype>(.*?)<\/gdacs:eventtype>/.exec(x)?.[1] || '';
                if (title) items.push({ title, description: '', severity, country, eventType: eventtype, alertScore: 0 });
            }
            const sev = { Red: 3, Orange: 2, Green: 1 };
            activeEvents = items.sort((a, b) => (sev[b.severity] || 0) - (sev[a.severity] || 0)).slice(0, 5);
        } catch {}
    }

    res.json({ enso, activeEvents, generatedAt: new Date().toISOString() });
});

// GET /api/hydro-intelligence/basin-brief
// Full hydrological context for a drawn bbox
router.get('/basin-brief', async (req, res) => {
    const { bbox, gauges } = req.query;
    if (!bbox) return res.status(400).json({ error: 'bbox query param is required' });

    const [minLon, minLat, maxLon, maxLat] = bbox.split(',').map(Number);
    const centroid = [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
    const result = { bbox: [minLon, minLat, maxLon, maxLat], centroid, generatedAt: new Date().toISOString() };

    await Promise.allSettled([
        // USGS streamflow percentile
        (async () => {
            const url = `https://waterservices.usgs.gov/nwis/iv/?format=json&bBox=${minLon},${minLat},${maxLon},${maxLat}&parameterCd=00060&siteStatus=active`;
            const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0' } });
            if (!resp.ok) throw new Error('USGS unavailable');
            const json = await resp.json();
            const series = json?.value?.timeSeries || [];
            result.gaugeCount = series.length;
            result.streamflow = series.slice(0, 3).map(s => ({
                site: s.sourceInfo?.siteCode?.[0]?.value,
                name: s.sourceInfo?.siteName,
                value: parseFloat(s.values?.[0]?.value?.[0]?.value),
                unit: s.variable?.unit?.unitCode,
                lat: parseFloat(s.sourceInfo?.geoLocation?.geogLocation?.latitude),
                lon: parseFloat(s.sourceInfo?.geoLocation?.geogLocation?.longitude),
            }));
        })().catch(() => { result.streamflow = []; result.gaugeCount = 0; }),

        // NOAA NWS flood alerts in bbox
        (async () => {
            const url = `https://api.weather.gov/alerts/active?status=actual&message_type=alert&event=Flood%20Warning,Flash%20Flood%20Warning,Flood%20Watch`;
            const resp = await fetch(url, { headers: { 'User-Agent': 'HydroClaw/1.0' } });
            if (!resp.ok) throw new Error('NWS unavailable');
            const json = await resp.json();
            result.floodAlerts = (json?.features || []).slice(0, 5).map(f => ({
                event: f.properties.event,
                area: f.properties.areaDesc,
                severity: f.properties.severity,
                headline: f.properties.headline,
                expires: f.properties.expires,
            }));
        })().catch(() => { result.floodAlerts = []; }),

        // Open-Meteo 30-day precipitation anomaly
        (async () => {
            const today = new Date().toISOString().split('T')[0];
            const start = new Date(Date.now() - 30 * 86400 * 1000).toISOString().split('T')[0];
            const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${centroid[1]}&longitude=${centroid[0]}&start_date=${start}&end_date=${today}&daily=precipitation_sum&timezone=auto`;
            const resp = await fetch(url);
            if (!resp.ok) throw new Error('Open-Meteo unavailable');
            const json = await resp.json();
            const vals = json?.daily?.precipitation_sum?.filter(v => v != null) || [];
            const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
            result.precipAnomaly = { mean_mm_day: Math.round(mean * 10) / 10, n_days: vals.length, source: 'Open-Meteo ERA5' };
        })().catch(() => {}),

        // ENSO
        (async () => {
            const text = await fetchCached('https://www.cpc.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc.txt', 6 * 3600 * 1000);
            const t = String(text).split('\n\n')[0];
            result.enso = {
                phase: t.match(/La Niña/i) || t.match(/La Nina/i) ? 'La Niña' : t.match(/El Niño/i) || t.match(/El Nino/i) ? 'El Niño' : 'Neutral',
                source: 'NOAA CPC'
            };
        })().catch(() => { result.enso = { phase: 'Unknown', source: 'unavailable' }; }),
    ]);

    res.json(result);
});

// POST /api/hydro-intelligence/identify-problem
router.post('/identify-problem', async (req, res) => {
    const { bbox, signals, context } = req.body;
    if (!bbox) return res.status(400).json({ error: 'bbox required' });

    try {
        const manifestDir = path.join(__dirname, '../../compute/problem-manifests');
        const files = await fs.readdir(manifestDir).catch(() => []);
        const manifests = [];
        for (const f of files.filter(f => f.endsWith('.json'))) {
            try {
                const raw = await fs.readFile(path.join(manifestDir, f), 'utf8');
                manifests.push(JSON.parse(raw));
            } catch {}
        }

        const scored = manifests.map(m => {
            let score = 0;
            const sig = (signals || []).map(s => s.vertical || '').join(',').toLowerCase();
            if (m.tags?.some(t => sig.includes(t))) score += 2;
            if (context?.drought && m.id?.includes('drought')) score += 3;
            if (context?.flood && (m.id?.includes('flood') || m.id?.includes('frequency'))) score += 3;
            if (context?.trend && m.id?.includes('trend')) score += 2;
            score += Math.random() * 0.5;
            return { ...m, relevanceScore: Math.round(score * 10) / 10 };
        }).sort((a, b) => b.relevanceScore - a.relevanceScore);

        res.json({ manifests: scored, bbox });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/hydro-intelligence/data-audit
router.post('/data-audit', async (req, res) => {
    const { manifestId, projectPath } = req.body;
    if (!manifestId || !projectPath) return res.status(400).json({ error: 'manifestId and projectPath required' });

    try {
        const manifestDir = path.join(__dirname, '../../compute/problem-manifests');
        const files = await fs.readdir(manifestDir).catch(() => []);
        let manifest = null;
        for (const f of files) {
            try {
                const raw = await fs.readFile(path.join(manifestDir, f), 'utf8');
                const m = JSON.parse(raw);
                if (m.id === manifestId) { manifest = m; break; }
            } catch {}
        }
        if (!manifest) return res.status(404).json({ error: 'Manifest not found' });

        const required = manifest.required_data || [];
        const gaps = required.map(r => ({ dataset: r, status: 'missing', notes: 'Not found in project workspace' }));
        res.json({ manifestId, projectPath, gaps, dataReady: gaps.length === 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/hydro-intelligence/knowledge-graph
router.get('/knowledge-graph', async (req, res) => {
    res.json({ nodes: [], edges: [], note: 'Knowledge graph empty — run an analysis to populate.' });
});

// POST /api/hydro-intelligence/knowledge-graph
router.post('/knowledge-graph', async (req, res) => {
    res.json({ ok: true });
});

// GET /api/hydro-intelligence/gdacs
// Returns GDACS events as GeoJSON with full properties (country, lat, lon, alertlevel, etc.)
router.get('/gdacs', async (req, res) => {
    try {
        // Try GDACS GeoJSON API first
        let geojson = null;
        try {
            const resp = await fetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH', {
                headers: { 'User-Agent': 'HydroClaw/1.0', 'Accept': 'application/json' }
            });
            if (resp.ok) geojson = await resp.json();
        } catch {}

        // Fallback: parse GDACS RSS and build GeoJSON manually
        if (!geojson?.features?.length) {
            const rssResp = await fetch('https://www.gdacs.org/xml/rss.xml', { headers: { 'User-Agent': 'HydroClaw/1.0' } });
            if (!rssResp.ok) throw new Error('GDACS unavailable');
            const xml = await rssResp.text();

            const features = [];
            const itemRegex = /<item>([\s\S]*?)<\/item>/g;
            let m;
            while ((m = itemRegex.exec(xml)) !== null) {
                const x = m[1];
                const g = (tag) => new RegExp(`<(?:gdacs:)?${tag}[^>]*>(.*?)<\/(?:gdacs:)?${tag}>`, 'i').exec(x)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
                const title = /<title>(.*?)<\/title>/i.exec(x)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
                const description = /<description>([\s\S]*?)<\/description>/i.exec(x)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
                const lat = parseFloat(g('latitude') || g('lat') || '0');
                const lon = parseFloat(g('longitude') || g('long') || '0');
                const pubDate = /<pubDate>(.*?)<\/pubDate>/i.exec(x)?.[1] || '';
                const guid = /<guid[^>]*>(.*?)<\/guid>/i.exec(x)?.[1] || '';
                const alertlevel = g('alertlevel') || g('severity') || 'Green';
                const eventtype = g('eventtype') || g('eventType') || '';
                const country = g('country') || g('countryname') || '';
                const alertscore = parseFloat(g('alertscore') || '0');
                const eventid = g('eventid') || '';
                const population = g('population') || '';
                const fromdate = g('fromdate') || pubDate;

                if (!title) continue;
                features.push({
                    type: 'Feature',
                    geometry: lat && lon ? { type: 'Point', coordinates: [lon, lat] } : null,
                    properties: {
                        title, description, alertlevel, eventtype, country, alertscore,
                        eventid, population: population ? parseInt(population) : null,
                        pubDate: fromdate, guid,
                        url: guid.startsWith('http') ? guid : undefined,
                        lat, lon,
                    }
                });
            }
            geojson = { type: 'FeatureCollection', features };
        }

        res.json(geojson);
    } catch (err) {
        console.error('GDACS route error:', err.message);
        res.status(503).json({ type: 'FeatureCollection', features: [], error: err.message });
    }
});

// ─── Monitor Chat ──────────────────────────────────────────────────────────
// Backs the Hydro Monitor dashboard's embedded chat widget (src/components/
// hydro-monitor/view/MonitorChat.tsx). Unlike the main Agent chat, this is a
// single non-tool turn (via ../utils/llmSingleTurn.js) grounded only in the
// dashboard state the browser already has in hand — no session, no file access.
const MONITOR_CHAT_SKILLS = [
    { id: 'hydro-open-meteo-fetch', description: 'Fetch historical/forecast climate data (precip, temp, ET, soil moisture) for a lat/lon — no credentials needed.' },
    { id: 'hydro-qaqc-streamflow', description: 'Quality-check a streamflow time series (gaps, flatlines, outliers).' },
    { id: 'hydro-resample', description: 'Resample a time series to a different frequency (e.g. hourly -> daily).' },
    { id: 'hydro-spi-computation', description: 'Compute the Standardized Precipitation Index (drought severity).' },
    { id: 'hydro-baseflow-separation', description: 'Separate baseflow from a streamflow hydrograph.' },
    { id: 'hydro-flood-frequency', description: 'Fit a flood-frequency distribution to annual peak flows and estimate return periods.' },
    { id: 'hydro-mann-kendall', description: 'Mann-Kendall trend test on a time series.' },
    { id: 'hydro-percentile-rank', description: 'Rank a current value against its historical percentile distribution.' },
    { id: 'hydro-water-balance', description: 'Compute a simple water balance (P - ET - Q = dS) for a region.' },
];

function buildMonitorChatPrompt(question, context) {
    return `You are a hydrology assistant embedded in a live situational-awareness dashboard called Hydro Monitor. Do not use any tools, do not explore files, do not ask clarifying questions — you only see what is provided below.

## Current dashboard state
${JSON.stringify(context, null, 2)}

## Available compute skills you may propose (do not invent others)
${JSON.stringify(MONITOR_CHAT_SKILLS, null, 2)}

## User's question
"${question}"

Answer the question grounded ONLY in the dashboard state above — if it doesn't contain enough to answer, say so plainly rather than guessing.

If (and only if) the question is asking you to run/launch/check/analyze something (not just asking a question), also propose a concrete task list using ONLY the skills listed above. Each task needs a unique "id", a "skill" id from the list, and a "params" object with whatever inputs that skill needs (e.g. lat/lon from the dashboard's selected region, if present). If nothing actionable is being asked, set "proposedSwarm" to null.

Respond with ONLY a single JSON object, no other text, no markdown code fences:
{"answer": "<your grounded answer, 2-4 sentences>", "proposedSwarm": {"objective": "<short label>", "tasks": [{"id": "task-1", "skill": "<skill id>", "params": {}, "dependsOn": [], "claimChecks": []}]} | null}`;
}

function parseMonitorChatText(text) {
    if (!text) return { answer: 'No response from the model.', proposedSwarm: null };
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const jsonText = jsonMatch ? jsonMatch[0] : cleaned;
    try {
        const parsed = JSON.parse(jsonText);
        return {
            answer: typeof parsed.answer === 'string' ? parsed.answer : 'Could not parse a response.',
            proposedSwarm: parsed.proposedSwarm && Array.isArray(parsed.proposedSwarm.tasks) && parsed.proposedSwarm.tasks.length > 0
                ? parsed.proposedSwarm
                : null,
        };
    } catch (err) {
        console.error('[monitor-chat] Failed to parse response as JSON:', err.message, '\nRaw text:', text);
        return { answer: text.slice(0, 800), proposedSwarm: null };
    }
}

// POST /api/hydro-intelligence/monitor-chat
// Body: { question: string, context: object, provider?: 'claude'|'codex'|'gemini' }
router.post('/monitor-chat', async (req, res) => {
    const { question, context, provider = 'claude' } = req.body || {};
    if (!question || typeof question !== 'string') {
        return res.status(400).json({ error: 'question (string) is required' });
    }

    const prompt = buildMonitorChatPrompt(question, context || {});
    try {
        const text = await runSingleTurn(provider, prompt, process.cwd(), 45000);
        res.json(parseMonitorChatText(text));
    } catch (error) {
        console.error('[monitor-chat] failed:', error.message);
        res.status(502).json({ error: error.message, answer: 'Could not reach the assistant right now.', proposedSwarm: null });
    }
});

export default router;
