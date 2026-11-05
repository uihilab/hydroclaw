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

const NETWORK = {
  python: /\bimport\s+(requests|urllib\d?|httpx|aiohttp|socket|ftplib|http\.client)\b|\bfrom\s+(requests|urllib\d?|httpx|aiohttp|socket|ftplib|http)\b|\burlopen\s*\(|\brequests\.(get|post|request|Session)\b|\b(read_csv|read_json|read_table|read_parquet|open_dataset|open_mfdataset)\s*\(\s*f?["']https?:/,
  r: /\bdownload\.file\s*\(|\b(httr2?|curl|RCurl)::|\blibrary\s*\(\s*["']?(httr2?|curl|RCurl)\b|\b(read\.csv|read\.table|readLines|fread|read_csv)\s*\(\s*["']https?:|\burl\s*\(\s*["']https?:/,
  node: /\bfetch\s*\(|\brequire\s*\(\s*["'](node:)?(https?|axios|node-fetch|net)["']\s*\)|\bfrom\s+["'](node:)?(https?|axios|node-fetch|net)["']/,
};

const RANDOM = {
  python: /\b(np|numpy)\.random\b|\bdefault_rng\s*\(|\bimport\s+random\b|\bfrom\s+random\s+import\b|\brandom\.(random|uniform|gauss|normalvariate|choice|choices|randint|sample|shuffle)\s*\(|\.rvs\s*\(|\btorch\.(rand|randn|normal)\b|\bFaker\b|\bmake_(regression|classification|blobs|moons|friedman\d)\s*\(/,
  r: /\b(rnorm|runif|rexp|rgamma|rpois|rbinom|rnbinom|rlnorm|rweibull|rbeta|rcauchy|rt|rchisq|rgev|rgpd|rmvnorm|rCopula|set\.seed)\s*\(|\bsample\s*\(/,
  node: /\bMath\.random\s*\(|\bcrypto\.random/,
};

// Shapes made from nothing: waves, ramps and constant fills. Fetch steps only; an
// analysis legitimately builds grids and harmonics from the data it read.
const SHAPES = {
  python: /\b(np|numpy)\.(sin|cos|linspace)\s*\(|\bmath\.(sin|cos)\s*\(/,
  r: /\b(sin|cos)\s*\(/,
  node: /\bMath\.(sin|cos)\s*\(|\bnew\s+Array\s*\(/,
};

// Words that name fabrication, anywhere in the source (comments included: they state intent).
const WORDS = [
  /\b\w*(mock|fake|dummy)\w*\b/i,
  /\b(placeholder|made[\s_-]?up|invented|fabricat\w*|surrogate)[\s_-]*(data|values?|series|grid|record|observations?)\b/i,
  /\bsynthetic[\s_-]*(data|series|grid|record|values?|observations?|discharge|flow|precip\w*|rain\w*|temp\w*|surge|levels?|stations?)\b/i,
  /\b(simulat\w*|generat\w*)[\s_-]+(fake|dummy|synthetic|random|placeholder|stand[\s_-]?in)\b/i,
  /\bfall[\s_-]?back\b[^\n]{0,80}\b(data|values?|series|grid|random|synthetic|generated?)\b/i,
  /\b(data|values?|series|grid)\b[^\n]{0,60}\bfall[\s_-]?back\b/i,
  /\bif\b[^\n]{0,60}\b(fail\w*|empty|missing|unavailable|error)\b[^\n]{0,60}\b(generate|simulate|synthesi[sz]e|invent)\b/i,
];

// Resampling of data the step read is how uncertainty is estimated; random draws are
// allowed in analysis steps only when the method or the script says that is their use.
const RESAMPLING = /bootstrap|resampl|permutation|monte[\s_-]?carlo|confidence|credible|uncertaint|ci_low|ci_high|p[\s_-]?value|null distribution|surrogate test/i;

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
    else if (!RESAMPLING.test(`${methodId} ${src}`)) hit('random_without_resampling', random, body, 'random draws in an analysis step are allowed only to resample the data it read (bootstrap, permutation, Monte Carlo uncertainty); say so in the method or the script');
  }
  if (fetch) {
    const shapes = SHAPES[runtime] || SHAPES.python;
    if (shapes.test(body)) hit('generated_values_in_fetch', shapes, body, 'a fetch step builds values (waves, ramps, constant fills) instead of returning what the source sent');
  } else {
    const net = NETWORK[runtime] || NETWORK.python;
    if (net.test(body)) hit('network_in_analysis', net, body, 'an analysis step reaches the network; data come only from fetch steps, through their data tools');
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
