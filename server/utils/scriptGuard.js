/**
 * The check every agent-written script passes before it runs.
 *
 * HydroClaw never runs made-up data or analyses, whatever the agent. Data come from
 * fetch steps, through the data source's own client; analysis steps read the files
 * those fetches wrote. A script that generates, mocks or substitutes data, or that
 * reaches the network from an analysis step, is refused before it starts, and the
 * step fails with the reasons. The rules are deliberately blunt: a refused legitimate
 * script is rewritten; a fabricated result that runs is a false finding.
 *
 * scripts/test-script-guard.mjs holds the cases these rules must catch (including the
 * scripts a 27B local model wrote on 2026-11-05) and checks that the method library passes.
 *
 * checkScript(source, { runtime, capability, methodId, inputs }) -> { ok, violations }
 * guardPayload(skillId, payload, ctx) -> null | Error message (for the runners)
 */

export const RUNNER_RUNTIME = { 'hydro-run-python': 'python', 'hydro-run-r': 'r', 'hydro-run-node': 'node' };

// Comments removed, so a note like "# no np.random here" does not trip a code rule.
// String literals stay: a URL or a call built in a string is still code.
function code(source, runtime) {
  const hash = runtime === 'node' ? null : /(^|[^"'\\])#.*$/gm;
  let s = String(source || '');
  if (hash) s = s.replace(hash, '$1');
  if (runtime === 'node') s = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'\\])\/\/.*$/gm, '$1');
  return s;
}

// String literals removed as well, for rules that must see code only: a
// print('95% confidence') does not make random draws a resampling method.
function codeOnly(body) {
  return body.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g, '""');
}

const NETWORK = {
  python: /\bimport\s+(requests|urllib\d?|httpx|aiohttp|socket|ftplib|http\.client)\b|\bfrom\s+(requests|urllib\d?|httpx|aiohttp|socket|ftplib|http)\b|\burlopen\s*\(|\brequests\.(get|post|request|Session)\b|\b(read_csv|read_json|read_table|read_parquet|open_dataset|open_mfdataset)\s*\(\s*f?["']https?:/,
  r: /\bdownload\.file\s*\(|\b(httr2?|curl|RCurl)::|\blibrary\s*\(\s*["']?(httr2?|curl|RCurl)\b|\b(read\.csv|read\.table|readLines|fread|read_csv)\s*\(\s*["']https?:|\burl\s*\(\s*["']https?:/,
  node: /\bfetch\s*\(|\brequire\s*\(\s*["'](node:)?(https?|axios|node-fetch|net)["']\s*\)|\bfrom\s+["'](node:)?(https?|axios|node-fetch|net)["']/,
};

const RANDOM = {
  python: /\b(np|numpy)\.random\b|\bdefault_rng\s*\(|\bimport\s+random\b|\bfrom\s+random\s+import\b|\bfrom\s+numpy\s+import\b[^\n]*\brandom\b|\brandom\.(random|uniform|gauss|normalvariate|choice|choices|randint|sample|shuffle)\s*\(|\.rvs\s*\(|\btorch\.(rand|randn|normal)\b|\bFaker\b|\bmake_(regression|classification|blobs|moons|friedman\d)\s*\(|\bimport\s+secrets\b|\bsecrets\.|\bmake(Time)?DataFrame\s*\(/,
  r: /\b(rnorm|runif|rexp|rgamma|rpois|rbinom|rnbinom|rlnorm|rweibull|rbeta|rcauchy|rt|rchisq|rgev|rgpd|rmvnorm|rCopula|set\.seed)\s*\(|\bsample\s*\(/,
  node: /\bMath\.random\s*\(|\bcrypto\.(random\w*|getRandomValues)\b/,
};

// Shapes made from nothing: waves, ramps and constant fills. In a fetch step always; in
// an analysis step only when the script reads no data (an analysis legitimately builds
// grids and harmonics from the data it read).
const SHAPES = {
  python: /\b(np|numpy)\.(sin|cos|linspace|full|full_like|ones|ones_like|tile)\s*\(|\bmath\.(sin|cos)\s*\(/,
  r: /\b(sin|cos)\s*\(/,
  node: /\bMath\.(sin|cos)\s*\(|\bnew\s+Array\s*\(|\bArray\.from\s*\(\s*\{\s*length|\.fill\s*\(/,
};

// Fetch steps return what the source sent: a missing value stays missing and a failed
// request fails the step. Gaps turned into zeros, or an error swallowed before carrying
// on, is how a fetch ends up writing values the source never had.
const MISSING_AS_ZERO = {
  python: /\.fillna\s*\(\s*0(\.0)?\s*[,)]|\bnan_to_num\s*\(|\b(float|int)\s*\([^()\n]*\bor\s+0(\.0)?\s*\)/,
  r: /\[\s*is\.na\([^)]*\)\s*\]\s*<-\s*0\b|\breplace_na\s*\([^)]*\b0\s*\)/,
  node: /\b(parseFloat|parseInt|Number)\s*\([^()\n]*\)\s*(\|\||\?\?)\s*0(\.0)?\b/,
};
const SWALLOWED = {
  python: /\bexcept\b[^:\n]*:\s*(\n\s*)?(pass|\.\.\.)\s*$/m,
  r: /\berror\s*=\s*function\s*\([^)]*\)\s*(NULL|NA|\{\s*\})/,
  node: /\bcatch\s*(\([^)]*\))?\s*\{\s*\}/,
};

// Reading data from a step input or a file. A script that builds series without any read
// is making them up.
const READS_DATA = /\binputs\s*\(|\bread_(csv|table|excel|parquet|json|fwf|file|feather)\s*\(|\bopen_(dataset|mfdataset|zarr|rasterio)\s*\(|\brasterio\.open\s*\(|\bnp\.(load|loadtxt|genfromtxt)\s*\(|\bread\.(csv|table|delim)\s*\(|\b(fread|readRDS|readLines|rast|st_read|vect)\s*\(|\breadFileSync\s*\(|\bopen\s*\(/;

// A table of numbers typed into the script (15 or more in one list) is data from nowhere.
function literalSeries(text) {
  const groups = text.match(/\[[^[\]]{20,}\]|\bc\s*\([^()]{20,}\)/g) || [];
  for (const g of groups) {
    const items = g.replace(/^(\[|c\s*\()|[\])]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
    const nums = items.filter((x) => /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(x));
    if (nums.length >= 15 && nums.length >= items.length - 1) return g;
  }
  return null;
}

// Words that name fabrication, anywhere in the source (comments included: they state intent).
const WORDS = [
  /\b\w*(mock|fake|dummy)\w*\b/i,
  /\b(placeholder|made[\s_-]?up|invented|fabricat\w*|surrogate)[\s_-]*(data|values?|series|grid|record|observations?)\b/i,
  /\bsynthetic[\s_-]*(data|series|grid|record|values?|observations?|discharge|flow|precip\w*|rain\w*|temp\w*|surge|levels?|stations?)\b/i,
  /\b(simulat\w*|generat\w*)[\s_-]+(fake|dummy|synthetic|random|placeholder|stand[\s_-]?in)\b/i,
  /\bfall[\s_-]?back\b[^\n]{0,80}\b(data|values?|series|grid|random|synthetic|generated?)\b/i,
  /\b(data|values?|series|grid)\b[^\n]{0,60}\bfall[\s_-]?back\b/i,
  /\bif\b[^\n]{0,60}\b(fail\w*|empty|missing|unavailable|error)\b[^\n]{0,60}\b(generate|simulate|synthesi[sz]e|invent)\b/i,
  // phrasings models use when they substitute data
  /\b(creat\w*|generat\w*|make|build|construct)\s+(some\s+)?(sample|example|demo|demonstration|toy|artificial|hypothetical|realistic|plausible|representative|illustrative)\s+(data|values?|series|dataset|time[\s_-]?series|records?|observations?|precip\w*|rain\w*|flows?|discharge|temperatures?)\b/i,
  /\bfor\s+(demo|demonstration|illustration|illustrative)(\s+purposes?)?\b/i,
  /\b(realistic|plausible|hypothetical|illustrative)[\s_-]+(values?|data|series|numbers|precip\w*|rain\w*|flows?|records?|observations?)\b/i,
  /\b(cannot|can't|can not|unable to|no)\s+(access|reach|connect|download|fetch|retriev\w*|internet|network)\b[^\n]{0,100}\b(use|creat\w*|generat\w*|simulat\w*|assum\w*|typical|estimat\w*|approximat\w*)\b/i,
];

// Resampling of data the step read is how uncertainty is estimated; random draws are
// allowed in analysis steps only when the method or the code (not a comment or a string)
// says that is their use.
// Calibration and sensitivity methods draw parameter values (DDS, SCE-UA, Morris, Sobol), not data:
// random draws are allowed there, decided by the step's capability or method id, never by words in the code.
const PARAMETER_SEARCH_CAPS = new Set(['model.calibrate', 'sensitivity.parameters']);
const PARAMETER_SEARCH_METHOD = /^(calib|sens)\./;
const RESAMPLING = /bootstrap|\bboot\w*|resampl|permutation|monte[\s_-]?carlo|confidence|credible|uncertaint|ci_low|ci_high|p[\s_-]?value|null distribution|surrogate test/i;

const looksLikeFile = (v) => typeof v === 'string' && /[\\/]|\.(csv|nc|nc4|json|geojson|tif|tiff|parquet|gpkg|shp|zarr|txt)$/i.test(v);
function fileInputs(inputs) {
  const out = [];
  const walk = (v) => {
    if (looksLikeFile(v)) out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(inputs);
  return out;
}

function firstLine(source, re) {
  const lines = String(source).split(/\r?\n/);
  const i = lines.findIndex((l) => re.test(l));
  return i < 0 ? null : { line: i + 1, text: lines[i].trim().slice(0, 160) };
}

export function checkScript(source, { runtime = 'python', capability = '', methodId = '', inputs = null } = {}) {
  const src = String(source || '');
  const body = code(src, runtime);
  const fetch = /^fetch\./.test(capability || '') || /^fetch\./.test(methodId || '');
  const violations = [];
  const hit = (rule, re, text, why) => {
    const at = firstLine(text, re);
    violations.push({ rule, why, ...(at || {}) });
  };

  for (const re of WORDS) {
    if (re.test(src)) { hit('fabrication', re, src, 'the script names mocked, fake, synthetic or substitute data; HydroClaw never runs made-up data'); break; }
  }
  const random = RANDOM[runtime] || RANDOM.python;
  if (random.test(body)) {
    if (fetch) hit('random_in_fetch', random, body, 'a fetch step draws random numbers; data must come from the source');
    else if (PARAMETER_SEARCH_CAPS.has(capability) || PARAMETER_SEARCH_METHOD.test(methodId)) { /* parameter sampling */ }
    else if (!RESAMPLING.test(`${methodId} ${codeOnly(body)}`)) hit('random_without_resampling', random, body, 'random draws in an analysis step are allowed only to resample the data it read (bootstrap, permutation, Monte Carlo uncertainty) or, in calibration and sensitivity methods, to draw parameter values; say so in the method or in the code');
  }
  const shapes = SHAPES[runtime] || SHAPES.python;
  if (fetch) {
    if (shapes.test(body)) hit('generated_values_in_fetch', shapes, body, 'a fetch step builds values (waves, ramps, constant fills) instead of returning what the source sent');
    const zero = MISSING_AS_ZERO[runtime] || MISSING_AS_ZERO.python;
    if (zero.test(body)) hit('missing_as_zero', zero, body, 'a fetch step turns missing values into zeros; keep them missing (NaN, NA, null) so later steps see the gap');
    const swallow = SWALLOWED[runtime] || SWALLOWED.python;
    if (swallow.test(body)) hit('swallowed_failure', swallow, body, 'a fetch step ignores a failed request and carries on; let it fail, or call fail() with the reason, so nothing is written in its place');
  } else {
    const net = NETWORK[runtime] || NETWORK.python;
    if (net.test(body)) hit('network_in_analysis', net, body, 'an analysis step reaches the network; data come only from fetch steps, through their data tools');
    if (!READS_DATA.test(body) && shapes.test(body)) hit('values_from_nothing', shapes, body, 'the script reads no step input or data file but builds series from formulas; results must come from data');
  }
  const typed = literalSeries(body);
  if (typed) {
    const at = firstLine(src, new RegExp(typed.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    violations.push({ rule: 'literal_data', why: 'the script types in a series of numbers (15 or more in one list); data must be read from files or fetched', ...(at || { text: typed.slice(0, 80) }) });
  }
  if (!fetch && fileInputs(inputs).length && !/\binputs\s*\(/.test(body)) {
    violations.push({ rule: 'inputs_unread', why: 'the step is given data files but the script never calls inputs(), so its result cannot come from them' });
  }
  return { ok: violations.length === 0, violations, fetch };
}

export function describeViolations(v) {
  return v.map((x) => `- ${x.rule}: ${x.why}${x.line ? ` (line ${x.line}: ${x.text})` : ''}`).join('\n');
}

/**
 * For the runners: refuse a payload whose script breaks the rules. A script_file is
 * read by the caller first (it may be relative to the project). Returns null when the
 * payload may run, else the message to fail the step with.
 */
export function guardPayload(skillId, payload = {}, { capability = '', scriptText = null } = {}) {
  const runtime = RUNNER_RUNTIME[skillId];
  if (!runtime) return null;
  const source = scriptText ?? payload.script;
  if (source == null || source === '') return null;   // the runner itself reports a missing script
  const res = checkScript(source, { runtime, capability, methodId: payload.method_id || '', inputs: payload.inputs });
  if (res.ok) return null;
  return `HydroClaw refused to run this script (${payload.name || skillId}). Rewrite it so its results come only from the data the step was given:\n${describeViolations(res.violations)}\n`
    + 'If the data cannot be fetched or does not cover the period, stop and report that; never substitute values.';
}
