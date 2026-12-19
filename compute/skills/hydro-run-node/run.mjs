// hydro-run-node/run.mjs
// Runs an agent-written ES-module script, typically against the vendored
// HydroLang library (datasources and hydrology functions). The script is
// saved to .hydroclaw/scripts/ and runs with inputs(), out(), emit(),
// complete(), fail(), writeJson() and hydrolang() in scope.
//
// Params: script | script_file, name, inputs (JSON object), method_id, output_dir
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pathToFileURL, fileURLToPath } from 'url';
import * as hc from '../_shared/hydroclaw.mjs';

const param = (k) => process.env[`SKILL_PARAM_${k.toUpperCase()}`] || '';
const name = (param('name') || 'method').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60);
let script = param('script');
if (!script && param('script_file')) {
  try { script = fs.readFileSync(param('script_file'), 'utf8'); } catch (e) { hc.fail(`Cannot read script_file: ${e.message}`); }
}
if (!script.trim()) hc.fail("Parameter 'script' (or 'script_file') is required");

process.env.HYDROCLAW_INPUTS = param('inputs') || '{}';
process.env.HYDROCLAW_OUTPUT_DIR = param('output_dir') || `Analysis/outputs/${name}`;

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const saved = path.join('.hydroclaw', 'scripts', `${stamp}_${name}.mjs`);
fs.mkdirSync(path.dirname(saved), { recursive: true });
const shared = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '_shared', 'hydroclaw.mjs')).href;
// The saved file is self-contained: it imports the helpers, then runs the script body.
const wrapped = `import { inputs, out, emit, fail, writeJson, hydrolang, valueColumns, complete as _complete } from '${shared}';\n`
  + `const complete = (r = {}) => _complete({ ...r, script: ${JSON.stringify(saved.replace(/\\/g, '/'))}, script_sha256: '${crypto.createHash('sha256').update(script).digest('hex')}', method_id: ${JSON.stringify(param('method_id') || null)} });\n`
  + `${script}\n`
  + `fail('Script finished without calling complete({...}) with its result');\n`;
fs.writeFileSync(saved, wrapped);

hc.emit({ type: 'start', message: `Running ${name} (node ${process.version})`, script: saved });
try {
  await import(pathToFileURL(path.resolve(saved)).href);
} catch (e) {
  hc.fail(`${e.name}: ${e.message}`);
}
