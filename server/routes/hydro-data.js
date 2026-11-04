import express from 'express';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { Codex } from '@openai/codex-sdk';
import { installedCodexBinary } from '../openai-codex.js';
import { CODEX_MODELS } from '../../shared/modelConstants.js';
import { readEndpoints, resolveEndpoint, complete } from '../agent/endpoints.js';
import { readPrefs, signedIn } from '../utils/agent-prefs.js';
import { agyCommand, geminiBackend } from '../utils/agent-clis.js';
import { resolveAgyModel } from '../gemini-cli.js';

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

// Each source's list is kept in ~/.hydroclaw/literature/ and served from
// there for six hours; ?refresh=1 fetches again. When the source cannot be
// reached, the saved list is served and marked stale.
const LIT_DIR = path.join(os.homedir(), '.hydroclaw', 'literature');
const LIT_TTL = 6 * 3600000;
const litFile = (key) => path.join(LIT_DIR, `${key.replace(/[^a-z0-9]+/gi, '-').slice(0, 80)}.json`);
function stored(keyOf, handler) {
    return async (req, res) => {
        const file = litFile(keyOf(req));
        const saved = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
        if (saved && !req.query.refresh && Date.now() - Date.parse(saved.savedAt) < LIT_TTL) {
            return res.json({ ...saved.body, savedAt: saved.savedAt, saved: true });
        }
        const send = res.json.bind(res);
        res.json = (body) => {
            if (res.statusCode < 400) {
                const savedAt = new Date().toISOString();
                fs.mkdir(LIT_DIR, { recursive: true })
                    .then(() => fs.writeFile(file, JSON.stringify({ savedAt, body })))
                    .catch((err) => console.error('Literature store:', err.message));
                return send({ ...body, savedAt, saved: false });
            }
            if (saved) { res.status(200); return send({ ...saved.body, savedAt: saved.savedAt, saved: true, stale: body?.error || true }); }
            return send(body);
        };
        req.saved = saved;
        return handler(req, res);
    };
}

// Digest writers: the provider preferred in Settings → Agent first, then the
// cheapest: a model served on this machine, a small model from an API key in
// .env, then each signed-in assistant (Claude Haiku, the smallest Codex model,
// Gemini Flash through Antigravity) and the saved custom endpoint (a lab
// server). A writer that fails (a usage limit, an expired sign-in) passes the
// list to the next.
const SMALL_MODELS = {
    groq: 'llama-3.1-8b-instant',
    together: 'meta-llama/Llama-3.2-3B-Instruct-Turbo',
    mistral: 'mistral-small-latest',
    fireworks: 'accounts/fireworks/models/llama-v3p1-8b-instruct',
};
async function localWriter() {
    for (const provider of ['ollama', 'lmstudio']) {
        const ep = await resolveEndpoint(provider);
        const list = await fetch(`${ep.url}/models`, { signal: AbortSignal.timeout(1500) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const model = list?.data?.[0]?.id;
        if (model) return { ...ep, model, provider };
    }
    return null;
}
async function digestWriters() {
    const writers = [];
    const local = await localWriter();
    if (local) writers.push({ id: local.provider, label: local.model, run: (req, signal) => complete(local, req, signal) });
    for (const [provider, model] of Object.entries(SMALL_MODELS)) {
        const ep = await resolveEndpoint(provider, { model }).catch(() => null);
        if (ep) writers.push({ id: provider, label: model, run: (req, signal) => complete(ep, req, signal) });
    }
    const [ready, { preferred }] = await Promise.all([signedIn(), readPrefs()]);
    if (ready.claude || process.env.ANTHROPIC_API_KEY) writers.push({ id: 'claude', label: 'Claude Haiku', run: claudeDigest });
    if (ready.codex || process.env.OPENAI_API_KEY) writers.push({ id: 'codex', label: CODEX_SMALL, run: codexDigest });
    if (ready.gemini) writers.push({ id: 'gemini', label: 'Gemini Flash', run: geminiDigest });
    const cfg = await readEndpoints();
    const saved = cfg.endpoints.find((e) => e.id === 'openai') || cfg.endpoints.find((e) => e.id === cfg.active);
    if (saved) writers.push({ id: 'openai-compatible', label: saved.model, slow: saved.format === 'job', run: (req, signal) => complete(saved, req, signal) });
    return [...writers.filter((w) => w.id === preferred), ...writers.filter((w) => w.id !== preferred)];
}
// One read-only turn of the signed-in Codex with its smallest model.
const CODEX_SMALL = CODEX_MODELS.OPTIONS.find((m) => /luna|mini/i.test(m.value))?.value || CODEX_MODELS.DEFAULT;
async function codexDigest({ system, turns }, signal) {
    const exe = installedCodexBinary();
    const codex = new Codex({ ...(exe ? { codexPathOverride: exe } : {}) });
    const thread = codex.startThread({ workingDirectory: os.tmpdir(), skipGitRepoCheck: true, sandboxMode: 'read-only',
        approvalPolicy: 'never', model: CODEX_SMALL, modelReasoningEffort: 'low' });
    const r = await thread.run(`${system}\n\n${turns.map((t) => t.content).join('\n\n')}`, { signal });
    if (!r.finalResponse) throw new Error('Codex returned no answer');
    return { text: r.finalResponse, usage: r.usage };
}

// One prompt to the signed-in Antigravity CLI with a Gemini Flash model.
async function geminiDigest({ system, turns }, signal) {
    if ((await geminiBackend()) !== 'agy') throw new Error('Antigravity CLI is not installed');
    const model = await resolveAgyModel('flash');
    const prompt = `${system}\n\n${turns.map((t) => t.content).join('\n\n')}`;
    const { stdout } = await promisify(execFile)(agyCommand(),
        ['-p', prompt, '--model', model, '--output-format', 'text', '--disable-slash-commands'],
        { cwd: os.tmpdir(), signal, windowsHide: true, maxBuffer: 4 << 20 });
    if (!stdout.trim()) throw new Error('Antigravity returned no answer');
    return { text: stdout.trim(), usage: null };
}

// One turn of the signed-in Claude Code with its smallest model and no tools.
async function claudeDigest({ system, turns }, signal) {
    const abortController = new AbortController();
    signal?.addEventListener('abort', () => abortController.abort(), { once: true });
    const q = query({
        prompt: turns.map((t) => t.content).join('\n\n'),
        options: { model: 'haiku', systemPrompt: system, maxTurns: 1, allowedTools: [], settingSources: [], cwd: os.tmpdir(), abortController },
    });
    for await (const m of q) {
        if (m.type === 'result') {
            if (m.subtype !== 'success' || m.is_error) throw new Error(m.result || m.subtype);
            return { text: m.result, usage: m.usage };
        }
    }
    throw new Error('Claude Code returned no answer');
}

// POST /api/hydro-data/literature/digest {source, filter?, papers: [{title, summary}]}
// A short digest of a list of papers by the first writer that answers.
// Cached by the exact list, so a source costs one small call until new
// papers appear.
const DIGEST_DIR = path.join(os.homedir(), '.hydroclaw', 'literature-digests');
const DIGEST_PROMPT = [
    'You brief a hydrologist on recent papers. From the numbered titles and abstract excerpts, write 3 to 5 bullets on what is new, each naming the theme and citing paper numbers like [2][7].',
    'Then one line starting "Worth reading:" with the one or two papers most useful to a water researcher and why, in a few words.',
    'Plain language, no hype, at most 220 words. Use only what the excerpts say.',
].join(' ');
router.post('/literature/digest', async (req, res) => {
    const { source = '', filter = '', papers = [] } = req.body || {};
    if (!Array.isArray(papers) || !papers.length) return res.status(400).json({ error: 'No papers to summarize' });
    const list = papers.slice(0, 30).map((p, i) => `[${i + 1}] ${String(p.title || '').slice(0, 220)}\n${String(p.summary || '').slice(0, 320)}`).join('\n\n');
    const key = crypto.createHash('sha1').update(`${source}|${filter}|${list}`).digest('hex').slice(0, 16);
    const file = path.join(DIGEST_DIR, `${key}.json`);
    const cached = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    if (cached) return res.json({ ...cached, cached: true });
    const failures = [];
    for (const w of await digestWriters()) {
        try {
            const { text, usage } = await w.run({ system: DIGEST_PROMPT, turns: [{ role: 'user', content: list }] },
                // A job API (a lab server) queues requests; give it longer than a chat API.
                AbortSignal.timeout(w.slow ? 300000 : 90000));
            const out = { text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(), model: w.label, usage, at: new Date().toISOString() };
            await fs.mkdir(DIGEST_DIR, { recursive: true });
            await fs.writeFile(file, JSON.stringify(out));
            return res.json({ ...out, cached: false });
        } catch (err) {
            failures.push(`${w.label}: ${err.message}`);
        }
    }
    res.status(502).json({ error: failures.length
        ? `Every signed-in model failed to write the summary: ${failures.join('; ')}. Try again later, or sign in to another assistant in Settings → Agent.`
        : 'No model is signed in to write the summary. Sign in to an assistant in Settings → Agent, run a model in Ollama or LM Studio, or add an API key.' });
});

// GET /api/hydro-data/literature/eartharxiv
// EarthArXiv's OAI-PMH feed: preprints of the last three weeks (oldest
// first, 50 a page), kept when their subjects, title or abstract are about
// water, newest first. Only records since the saved harvest are requested,
// and merged with the saved list.
const EARTHARXIV_OAI = 'https://eartharxiv.org/api/oai/';
const WATER = /hydrolog|water|flood|drought|river|stream|groundwater|aquifer|precipitat|rainfall|runoff|catchment|watershed|snow|glacier|soil moisture|evapotranspir|ocean|coast|sea level|estuar|wetland|lake|irrigation/i;
router.get('/literature/eartharxiv', stored(() => 'eartharxiv', async (req, res) => {
    const { signal, clear } = withTimeout(25000);
    try {
        const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
        const prior = req.saved?.body?.papers || [];
        // A day of overlap with the saved harvest catches records dated late.
        const from = req.saved ? [since, new Date(Date.parse(req.saved.savedAt) - 86400000).toISOString().slice(0, 10)].sort()[1] : since;
        let url = `${EARTHARXIV_OAI}?verb=ListRecords&metadataPrefix=oai_dc&from=${from}`;
        const papers = [];
        for (let page = 0; url && page < 6; page += 1) {
            const resp = await fetch(url, { signal, headers: HYDRO_HEADERS });
            if (!resp.ok) { clear(); return res.status(502).json({ error: `EarthArXiv answered ${resp.status}` }); }
            const xml = await resp.text();
            if (/<error code="noRecordsMatch"/.test(xml)) break;
            for (const [, rec] of xml.matchAll(/<record>([\s\S]*?)<\/record>/g)) {
                const all = (tag) => [...rec.matchAll(new RegExp(`<dc:${tag}>([\\s\\S]*?)<\\/dc:${tag}>`, 'g'))].map((m) => decodeEntities(m[1].trim()));
                const title = (all('title')[0] || '').replace(/\s+/g, ' ');
                const summary = (all('description')[0] || '').replace(/\s+/g, ' ');
                const subjects = all('subject').join(' ');
                if (!title || !WATER.test(`${title} ${subjects} ${summary}`)) continue;
                const ids = all('identifier');
                const doi = ids.find((x) => /^10\.\d+\//.test(x));
                const num = ids.find((x) => /^\d+$/.test(x));
                papers.push({
                    id: doi || num || title,
                    title,
                    summary: summary.slice(0, 600),
                    authors: all('creator').map((a) => a.replace(/[.]$/, '')),
                    link: doi ? `https://doi.org/${doi}` : `https://eartharxiv.org/repository/view/${num}/`,
                    published: all('date')[0] || '',
                    source: 'EarthArXiv',
                    journal: 'EarthArXiv preprint',
                });
            }
            const token = xml.match(/<resumptionToken[^>]*>([^<]+)<\/resumptionToken>/)?.[1];
            url = token ? `${EARTHARXIV_OAI}?verb=ListRecords&resumptionToken=${encodeURIComponent(decodeEntities(token))}` : null;
        }
        clear();
        const byId = new Map(prior.filter((p) => String(p.published) >= since).map((p) => [p.id, p]));
        for (const p of papers) byId.set(p.id, p);
        const all = [...byId.values()].sort((x, y) => String(y.published).localeCompare(String(x.published)));
        res.json({ papers: all, total: all.length, page: 1 });
    } catch (err) {
        clear();
        console.error('EarthArXiv error:', err.message);
        res.status(503).json({ error: 'Could not reach EarthArXiv', detail: err.message });
    }
}));

const decodeEntities = (t) => String(t || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

// GET /api/hydro-data/literature/hess
// Hydrology and Earth System Sciences (EGU/Copernicus) RSS feed
router.get('/literature/hess', stored(() => 'hess', async (req, res) => {
    const { signal, clear } = withTimeout(12000);
    try {
        const url = 'https://hess.copernicus.org/xml/rss2_0.xml';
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
            // The description holds escaped HTML: title<br>authors<br>citation<br>abstract.
            const parts = decodeEntities(g('description')).split(/<br\s*\/?>/i).map((t) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
            papers.push({
                id:        g('link') || g('guid'),
                title:     decodeEntities(g('title')),
                summary:   (parts[3] || parts[parts.length - 1] || '').slice(0, 350),
                authors:   (parts[1] || '').split(/,\s*|\s+and\s+/).filter(Boolean).slice(0, 4),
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
}));

// GET /api/hydro-data/literature/usgs-pubs
// USGS Publications Warehouse — open-access search
router.get('/literature/usgs-pubs', stored((req) => `usgs-${req.query.q || 'hydrology'}-${req.query.page || 1}`, async (req, res) => {
    const { q = 'hydrology', page = 1 } = req.query;
    const { signal, clear } = withTimeout(15000);
    try {
        const url = `https://pubs.usgs.gov/pubs-services/publication/?q=${encodeURIComponent(q)}&page_size=20&page_number=${page}&pub_x_days=365`;
        const resp = await fetch(url, { signal, headers: HYDRO_HEADERS });
        clear();
        if (!resp.ok) return res.status(resp.status).json({ error: 'USGS Publications unavailable' });

        const json = await resp.json();
        const papers = (json.records || []).map((item) => ({
            id:        item.indexId || String(item.id),
            title:     item.title || 'Untitled',
            summary:   (item.docAbstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 350),
            authors:   (item.contributors?.authors || []).slice(0, 4).map((a) => `${a.given || ''} ${a.family || ''}`.trim()),
            link:      item.doi ? `https://doi.org/${item.doi}` : `https://pubs.usgs.gov/publication/${item.indexId}`,
            published: item.publicationDate || item.displayToPublicDate || (item.publicationYear ? `${item.publicationYear}-01-01` : ''),
            source:    'USGS',
            journal:   item.seriesTitle?.text || 'USGS Publications',
        }));

        res.json({ papers, total: json.recordCount || papers.length, page: Number(page) });
    } catch (err) {
        clear();
        console.error('USGS Pubs error:', err.message);
        res.status(503).json({ error: 'Could not reach USGS Publications', detail: err.message });
    }
}));

// GET /api/hydro-data/literature/wrr
// Water Resources Research (AGU) — via Wiley RSS feed (open access)
router.get('/literature/wrr', stored(() => 'wrr', async (req, res) => {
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
}));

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
