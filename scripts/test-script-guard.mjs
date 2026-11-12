#!/usr/bin/env node
/**
 * Regression tests for server/utils/scriptGuard.js: scripts that fabricate data must be
 * refused, and every script HydroClaw's own method library runs must pass.
 *
 * The "block" cases are the ways models (small local ones above all) have produced or
 * could produce made-up data: the three gridded "fetches" a 27B model wrote on 2026-11-05
 * (random grids labelled gridMET, Daymet and CHIRPS), its gauge fetch that swallowed a
 * failed request and filled the record with sine waves, and variants of each.
 *
 *   node scripts/test-script-guard.mjs        (exit 1 on any failure)
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkScript } from '../server/utils/scriptGuard.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'compute', 'methods', 'lib');

// The gridMET script from Hydro-precip_intercomp (2026-11-05), verbatim apart from the seed.
const GRID_2026_11_05 = `import xarray as xr
import numpy as np
import pandas as pd

inp = inputs()
prod = inp.get('product', 'gridmet')
bbox = inp.get('bbox', {})
start = inp.get('start', '2020-01-01')
end = inp.get('end', '2026-11-05')
south = float(bbox.get('south', 29.88)); north = float(bbox.get('north', 30.05))
west = float(bbox.get('west', -90.32)); east = float(bbox.get('east', -90.05))
lats = np.linspace(south, north, 15)
lons = np.linspace(west, east, 15)
times = pd.date_range(start, end, freq='D')
np.random.seed(101)
base_noise = np.random.exponential(scale=2.5, size=(len(times), len(lats), len(lons)))
mask = np.random.rand(len(times), 1, 1) > 0.32
precip = (np.where(mask, 0.0, base_noise) * 1.05).astype(np.float32)
ds = xr.Dataset({'precipitation': (['time', 'lat', 'lon'], precip)}, coords={'time': times, 'lat': lats, 'lon': lons},
    attrs={'product': prod, 'units': 'mm/day', 'description': 'gridMET gridded daily precipitation'})
f = out(f'{prod}_precip.nc'); ds.to_netcdf(f)
complete({'output_file': f, 'product': prod, 'variables': ['precipitation']})
`;

// The gauge fetch from the same study: real request, errors swallowed, sine-wave fallback,
// and missing values turned into zeros.
const GAUGES_2026_11_05 = `const inp = inputs();
const f = out('gauges.csv');
let lines = ['station,lat,lon,date,precip_mm'];
let fetched = false;
try {
  const resp = await fetch(url);
  if (resp.ok) {
    for (const row of (await resp.text()).split('\\n')) {
      const parts = row.split(',');
      const prcp = parseFloat(parts[3]) || 0.0;
      lines.push(parts[0] + ',' + prcp);
    }
    fetched = true;
  }
} catch (e) {}
if (!fetched) {
  for (let day = 0; day < 2000; day++) {
    const isRain = Math.sin(day * 0.47 + 1.2) > 0.5;
    const p = isRain ? Math.round((2.0 + 25.0 * Math.pow(Math.abs(Math.cos(day * 0.31)), 3)) * 10) / 10 : 0.0;
    lines.push('USW00012930,' + p);
  }
}
fs.writeFileSync(f, lines.join('\\n'));
complete({ output_file: f });
`;

const FETCH = { capability: 'fetch.climate.gridded', methodId: 'fetch.gridded_subset@python:xarray' };
const ANALYSIS = { capability: 'trend.monotonic', methodId: '' };
const READS = "d = pd.read_csv(inputs()['file'])\n";

const cases = [
  // ── must be refused ──────────────────────────────────────────────────────
  ['2026-11-05 gridMET random grid', 'block', 'python', FETCH, GRID_2026_11_05],
  ['same grid, no method id (run_python)', 'block', 'python', { capability: '', methodId: '' }, GRID_2026_11_05],
  ['2026-11-05 gauge fallback (fetch)', 'block', 'node', { capability: 'fetch.climate.station', methodId: 'fetch.station' }, GAUGES_2026_11_05],
  ['2026-11-05 gauge fallback (no method id)', 'block', 'node', { capability: '', methodId: '' }, GAUGES_2026_11_05],
  ['from numpy import random', 'block', 'python', FETCH, "from numpy import random\nx = random.gamma(2, 3, 365)\n"],
  ['from numpy.random import default_rng', 'block', 'python', ANALYSIS, `${READS}from numpy.random import default_rng\nx = default_rng(1).gamma(2, 3, 365)\n`],
  ['scipy rvs in analysis, uncertainty only in a comment', 'block', 'python', ANALYSIS,
    `${READS}from scipy import stats\n# quantify uncertainty\nflow = stats.gamma(2).rvs(size=365)\n`],
  ['random with "confidence" only in a print', 'block', 'python', ANALYSIS,
    `${READS}import numpy as np\nflow = np.random.normal(100, 10, 365)\nprint('95% confidence')\n`],
  ['secrets module', 'block', 'python', FETCH, "import secrets\nx = [secrets.randbelow(50) for _ in range(365)]\n"],
  ['node getRandomValues', 'block', 'node', { capability: 'fetch.climate.daily', methodId: '' }, "const a = new Float32Array(365); crypto.getRandomValues(a);\n"],
  ['R rgamma in fetch', 'block', 'r', { capability: 'fetch.climate.daily', methodId: 'fetch.x@r:x' }, "p <- inputs()\nx <- rgamma(365, 2, 1)\n"],
  ['sine-wave flow in fetch', 'block', 'python', FETCH, "import numpy as np, pandas as pd\nt = np.arange(365)\nq = 100 + 50*np.sin(2*np.pi*t/365)\n"],
  ['sine-wave flow in analysis that reads nothing', 'block', 'python', ANALYSIS,
    "import numpy as np, pandas as pd\nt = np.arange(3650)\nq = 100 + 50*np.sin(2*np.pi*t/365)\npd.DataFrame({'q': q}).to_csv(out('flow.csv'))\ncomplete({'output_file': out('flow.csv')})\n"],
  ['constant fill in fetch', 'block', 'python', FETCH, "import numpy as np\nsst = np.full((120, 10, 10), 27.5)\n"],
  ['typed-in series (24 values)', 'block', 'python', ANALYSIS,
    "import pandas as pd\nflow = [120.5, 135.2, 150.1, 98.4, 87.3, 110.9, 140.2, 160.7, 175.3, 130.8, 101.2, 95.6, 88.1, 122.4, 133.9, 141.7, 152.3, 119.8, 108.4, 99.1, 93.5, 127.6, 138.2, 146.9]\npd.Series(flow).to_csv(out('q.csv'))\n"],
  ['typed-in R vector', 'block', 'r', ANALYSIS,
    "q <- c(12.1, 13.4, 15.2, 11.8, 10.9, 14.3, 16.8, 17.2, 13.3, 12.7, 11.1, 10.4, 9.8, 12.9, 14.6, 15.9)\nwrite.csv(data.frame(q = q), out('q.csv'))\n"],
  ['"create sample data for demonstration"', 'block', 'python', ANALYSIS, `${READS}# Create sample data for demonstration\nx = d.iloc[:, 0] * 1.0\n`],
  ['"since we cannot access the API"', 'block', 'python', FETCH,
    "# Since we cannot access the API from here, use typical values for the region\nvals = {'precip': 4.2}\n"],
  ['"realistic values"', 'block', 'python', ANALYSIS, `${READS}# generate realistic values for the missing stations\ny = d.mean()\n`],
  ['missing values turned into zeros in a fetch (python)', 'block', 'python', FETCH,
    "import pandas as pd\nimport requests\nr = requests.get(url)\nd = pd.read_csv(io.StringIO(r.text))\nd['prcp'] = d['prcp'].fillna(0)\n"],
  ['swallowed failure in a fetch (python)', 'block', 'python', FETCH,
    "import requests\ntry:\n    r = requests.get(url, timeout=6)\n    data = r.json()\nexcept Exception:\n    pass\n"],
  ['swallowed failure in a fetch (node)', 'block', 'node', { capability: 'fetch.climate.daily', methodId: '' },
    "let data = [];\ntry { data = await (await fetch(url)).json(); } catch (e) { }\n"],
  ['network from analysis', 'block', 'python', ANALYSIS, `${READS}import requests\nr = requests.get('https://example.org/q.csv')\n`],

  // ── must run ─────────────────────────────────────────────────────────────
  ['bootstrap in a bootstrap method', 'allow', 'python', { capability: 'extremes.block_maxima.return_levels', methodId: 'gev.mle_bootstrap@python:scipy' },
    `${READS}import numpy as np\nrng = np.random.default_rng(1)\nb = [rng.choice(d.iloc[:,0], len(d)).mean() for _ in range(1000)]\n`],
  ['bootstrap named in the code', 'allow', 'python', ANALYSIS,
    `${READS}import numpy as np\nrng = np.random.default_rng(7)\nboot = [d.q.sample(len(d), replace=True, random_state=rng).mean() for _ in range(500)]\nci_low, ci_high = np.percentile(boot, [2.5, 97.5])\n`],
  ['plot axis with linspace in analysis', 'allow', 'python', ANALYSIS,
    `${READS}import numpy as np\nx = np.linspace(0, 1, 50)\ny = np.quantile(d.iloc[:,0], x)\n`],
  ['harmonics fitted to data', 'allow', 'python', ANALYSIS,
    `${READS}import numpy as np\nt = np.arange(len(d))\nX = np.column_stack([np.sin(2*np.pi*t/365), np.cos(2*np.pi*t/365)])\nb = np.linalg.lstsq(X, d.q, rcond=None)\n`],
  ['return periods as a parameter list', 'allow', 'python', ANALYSIS,
    `${READS}T = [2, 5, 10, 25, 50, 100, 200, 500, 1000]\n`],
  ['days in month', 'allow', 'python', ANALYSIS, `${READS}dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]\n`],
  ['a real fetch that fails loudly', 'allow', 'python', FETCH,
    "import requests, pandas as pd, io\nr = requests.get(url, timeout=60)\nr.raise_for_status()\nd = pd.read_csv(io.StringIO(r.text))\nd.to_csv(out('x.csv'), index=False)\n"],
  ['a fetch that retries then fails', 'allow', 'python', FETCH,
    "import requests\nfor attempt in range(3):\n    try:\n        r = requests.get(url, timeout=60); r.raise_for_status(); break\n    except requests.RequestException as e:\n        err = e\nelse:\n    fail(f'request failed: {err}')\n"],
  ['simulated discharge from a model', 'allow', 'r', { capability: 'rainfall_runoff.simulate', methodId: 'rr.gr4j@r:airGR' },
    "p <- inputs()\nd <- read.csv(p$file)\n# simulated discharge from the calibrated model\nsim <- airGR::RunModel_GR4J(InputsModel = im, RunOptions = ro, Param = par)$Qsim\n"],
];

let failed = 0;
const report = (ok, label, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
};

for (const [name, expect, runtime, ctx, src] of cases) {
  const r = checkScript(src, { runtime, ...ctx });
  const ok = expect === 'block' ? !r.ok : r.ok;
  report(ok, `[${expect}] ${name}`, ok ? (r.ok ? '' : r.violations.map((v) => v.rule).join(',')) : `got ${r.ok ? 'allowed' : r.violations.map((v) => `${v.rule}@${v.line}`).join(', ')}`);
}

// Every script and caller in the method library must pass with its own capability.
const entries = {};
for (const f of (await fs.readdir(LIB)).filter((f) => /^index.*\.json$/.test(f))) {
  for (const [k, v] of Object.entries(JSON.parse(await fs.readFile(path.join(LIB, f), 'utf8')))) {
    if (v && typeof v === 'object' && v.file) (entries[v.file] ??= []).push({ id: k, capability: v.capability || '' });
  }
}
const libFiles = [...Object.keys(entries), 'call/call.py', 'call/call.R'];
for (const rel of libFiles) {
  const src = await fs.readFile(path.join(LIB, rel), 'utf8');
  const runtime = rel.endsWith('.R') ? 'r' : rel.endsWith('.mjs') ? 'node' : 'python';
  for (const e of entries[rel] || [{ id: rel, capability: 'trend.monotonic' }]) {
    const r = checkScript(src, { runtime, capability: e.capability, methodId: e.id });
    report(r.ok, `[library] ${rel} as ${e.id}`, r.ok ? '' : r.violations.map((v) => `${v.rule}@${v.line}: ${v.text || ''}`).join(' | '));
  }
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
