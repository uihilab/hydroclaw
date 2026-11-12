#!/usr/bin/env node
/**
 * Run one HydroClaw library script the way a plan step runs it: scriptGuard check with the
 * step's capability, package pre-flight through the runtime's runner, then the runner itself.
 *
 *   node scripts/run-library-method.mjs <method id> '<inputs json>' [--project <dir>] [--capability <id>]
 *
 * The method's entry in compute/methods/lib/index*.json gives the script and packages; the
 * method graph gives the import names. Prints the runner's final result line.
 */
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { libraryScript } from '../server/utils/methodLibrary.js';
import { checkScript, describeViolations, RUNNER_RUNTIME } from '../server/utils/scriptGuard.js';
import { loadSkillManifest, prepareSkill, buildSpawnArgs, buildSkillEnv } from '../server/utils/skillRunner.js';
import { loadGraph } from '../server/utils/graph.js';
import { capabilityIndex } from '../server/utils/capabilities.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const projectPath = path.resolve(opt('--project') || path.join(os.tmpdir(), 'hydroclaw-library-test'));
let capability = opt('--capability');
const [methodId, raw = '{}'] = args;
if (!methodId) { console.error('usage: run-library-method.mjs <method id> <inputs json>'); process.exit(2); }
const inputs = JSON.parse(raw);

const [base, impl] = methodId.split('@');
const [graphRuntime, pkg] = (impl || '').split(':');
// A container method's adapter is a Python script (it calls run_container).
const runtime = graphRuntime === 'container' ? 'python' : graphRuntime;
const G = await loadGraph();
const method = G.methods[base];
capability ||= method?.capability || '';
const lib = await libraryScript(methodId, capability, inputs);
if (!lib?.script) { console.error(`No library script for ${methodId}${lib?.missing ? ` (inputs lack ${lib.missing.join(', ')})` : ''}`); process.exit(2); }
// The import names the plan passes come from the capability index, as in planner.buildPlan.
const option = ((await capabilityIndex({ projectPath }))?.index?.[capability]?.options || []).find((o) => o.methodId === methodId);
const imports = option?.imports || undefined;

const check = checkScript(lib.script, { runtime, capability, methodId, inputs });
if (!check.ok) { console.log(JSON.stringify({ type: 'error', stage: 'scriptGuard', message: describeViolations(check.violations) })); process.exit(1); }

const skillId = Object.keys(RUNNER_RUNTIME).find((k) => RUNNER_RUNTIME[k] === runtime);
const manifest = await loadSkillManifest(skillId, projectPath);
const name = methodId.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60);
const payload = { name, method_id: methodId, packages: lib.packages || [pkg], ...(imports ? { imports } : {}), script: lib.script, inputs, output_dir: path.join('Data', name) };
await fs.mkdir(projectPath, { recursive: true });
const prep = await prepareSkill(manifest, payload, { capability });
if (!prep.ok) { console.log(JSON.stringify({ type: 'error', stage: 'prepare', message: prep.error })); process.exit(1); }
const t0 = Date.now();
const proc = spawn(prep.bin, buildSpawnArgs(manifest, payload), { cwd: projectPath, env: buildSkillEnv(payload, projectPath, manifest.runtime, manifest.id) });
let out = ''; let err = '';
proc.stdout.on('data', (d) => { out += d; });
proc.stderr.on('data', (d) => { err += d; });
proc.on('close', (code) => {
  const last = out.trim().split(/\r?\n/).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .find((x) => x && (x.type === 'complete' || x.type === 'error'));
  if (!last) console.log(JSON.stringify({ type: 'error', message: `no result line (exit ${code})`, stdout: out.slice(-1500), stderr: err.slice(-1500) }));
  else console.log(JSON.stringify({ ...last, seconds: Math.round((Date.now() - t0) / 1000), ...(last.type === 'error' ? { stderr: err.slice(-800) } : {}) }));
  process.exit(last?.type === 'complete' ? 0 : 1);
});
