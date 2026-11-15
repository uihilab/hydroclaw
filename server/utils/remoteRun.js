/**
 * server/utils/remoteRun.js
 * ─────────────────────────
 * Runs plan steps on a compute node (Settings → Compute) and syncs a study
 * with it. The node's work folder is the one the user chose; inside it
 * HydroClaw keeps to these rules:
 *
 *   <workDir>/
 *     .hydroclaw/            HydroClaw's own: runtime/venv, skills/<id>@<hash>
 *                            (content-addressed, never overwritten while in use)
 *     <study>/               a study folder HydroClaw created, marked by
 *       .hydroclaw/study.json  with the study's id; a folder without that
 *                            marker (the user's own data, another study of the
 *                            same name) is never written: the study then uses
 *                            <study>-<id>, or the run stops
 *       .hydroclaw/staging/<run>/   where one step writes; its files move into
 *                            Data/, Analysis/, ... only when the step succeeds
 *
 *   Nothing outside <workDir>/.hydroclaw and the study's own folder is
 *   written, and nothing is deleted except a run's staging folder.
 *
 * Order and concurrency: steps of a plan run in dependency order (hydro-swarm);
 * a step's outputs appear in the study folder only after it succeeded, so a
 * later step never reads a partial result and parallel steps never mix their
 * files. Running steps hold a shared lock on the study folder and Sync an
 * exclusive one, so a sync never replaces inputs under a running job. Package
 * installs into the node's environment take their own lock.
 *
 * Data: a step's inputs are copied only when the node lacks them or holds a
 * different version (size, modification time and SHA-256 checked on both
 * sides). Outputs larger than the pull limit stay on the node, listed with
 * their checksums in <study>/.hydroclaw/remote/files.json; a step on this
 * computer that needs one copies it first (ensureLocal). Sync never replaces a
 * newer file on the other side and never copies .hydroclaw/.
 *
 * Transport is ssh and tar (Windows 10+, macOS and Linux have both); remote
 * scripts run in bash. Plans need key authentication (BatchMode).
 */
import { spawn } from 'child_process';
import crypto from 'crypto';
import { createReadStream, existsSync, promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { loadNodeConfig } from '../compute-node.js';
import { SKILLS_DIR } from './skillRunner.js';

const PULL_LIMIT_MB = 50;
const POLL_MS = 15000;
const HASH_LIMIT = 512 * 1048576; // files above this are compared by size and time only
const SYNC_EXCLUDES = ['.git', 'node_modules', '__pycache__', '.DS_Store', '.hydroclaw'];
const OUTPUT_PARAMS = new Set(['output_dir', 'output_name', 'output_prefix']);
const MTIME_SLACK_S = 2; // file systems round modification times differently
const homes = new Map(); // node id -> absolute work folder on the node
const studyDirs = new Map(); // node id|study path -> study folder on the node

const isWin = process.platform === 'win32';
const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
// Windows' own ssh and bsdtar: Git's GNU tar reads "C:\..." as a remote host.
const SSH = isWin && existsSync(path.join(sys32, 'OpenSSH', 'ssh.exe')) ? path.join(sys32, 'OpenSSH', 'ssh.exe') : 'ssh';
const TAR = isWin && existsSync(path.join(sys32, 'tar.exe')) ? path.join(sys32, 'tar.exe') : 'tar';

export const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const posix = (p) => p.split(path.sep).join('/');
const safeRel = (rel) => !!rel && !path.posix.isAbsolute(rel) && !rel.split('/').includes('..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A node plans and Sync can reach without anyone typing: a key in the SSH agent, or a key file. */
export const unattended = (node) => node.auth === 'agent' || !!node.keyPath;

export async function loadRunnableNode(nodeId) {
  const node = await loadNodeConfig(nodeId);
  if (!unattended(node)) {
    throw new Error(`Compute node '${node.name || node.host}' has no key; plans and Sync need the SSH agent or a key file (Settings → Compute)`);
  }
  return node;
}

// Code an agent wrote (runner skills) or registered (skills outside compute/skills: the user's
// and the study's own, induced from repositories) rather than HydroClaw's reviewed skills.
export function isAgentCode(manifest) {
  if (/^hydro-run-/.test(manifest.id || '')) return true;
  const rel = path.relative(path.resolve(SKILLS_DIR), path.resolve(manifest._dir || ''));
  return rel.startsWith('..') || path.isAbsolute(rel);
}

function sshArgs(node) {
  return ['-p', String(node.port || 22), ...(node.keyPath ? ['-i', node.keyPath, '-o', 'IdentitiesOnly=yes'] : []),
    '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=30', `${node.user}@${node.host}`];
}

/** Run a command on the node; resolves with stdout. onLine streams stdout lines. */
export function ssh(node, command, { stdin = null, onLine = null, timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(SSH, [...sshArgs(node), command], { windowsHide: true });
    let out = '';
    let err = '';
    let partial = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error(`ssh to ${node.host} timed out`)); }, timeoutMs);
    proc.stdout.on('data', (d) => {
      const text = d.toString();
      out += text;
      if (onLine) {
        const lines = (partial + text).split('\n');
        partial = lines.pop();
        lines.filter(Boolean).forEach(onLine);
      }
    });
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('error', (e) => { clearTimeout(timer); reject(new Error(`ssh not available: ${e.message}`)); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (partial && onLine) onLine(partial);
      if (code === 0) resolve(out);
      else reject(Object.assign(new Error(`On ${node.host} (exit ${code}): ${(err || out).trim().slice(-800)}`), { code, stdout: out }));
    });
    if (stdin != null) proc.stdin.end(stdin);
    else proc.stdin.end();
  });
}

/** Run a bash script on the node (sent on stdin, so the login shell does not matter). */
const bash = (node, script, opts = {}) => ssh(node, 'bash -s', { ...opts, stdin: `set -u\n${script}\n` });

// Bash that takes the study folder's lock on fd 8 (shared for runs, exclusive for Sync).
const lockShared = (dir) => `mkdir -p ${shq(`${dir}/.hydroclaw`)}; exec 8>>${shq(`${dir}/.hydroclaw/lock`)}; if command -v flock >/dev/null; then flock -s 8; fi`;
const lockExclusive = (dir) => `mkdir -p ${shq(`${dir}/.hydroclaw`)}; exec 8>>${shq(`${dir}/.hydroclaw/lock`)}; if command -v flock >/dev/null; then flock -n -x 8 || { echo 'A HydroClaw step is running in this study on the node; sync when it has finished' >&2; exit 75; }; fi`;

/** Absolute work folder on the node: the folder the user set (workDir; ~ means the home folder). */
export async function remoteHome(node) {
  if (!homes.has(node.id)) {
    const w = node.workDir || '~';
    const target = w === '~' ? '"$HOME"' : w.startsWith('~/') ? `"$HOME"/${shq(w.slice(2))}` : shq(w);
    const dir = (await bash(node, `mkdir -p -- ${target} && cd -- ${target} && pwd -P`)).trim().split('\n').pop();
    if (!dir.startsWith('/')) throw new Error(`Could not resolve the work folder ${w} on ${node.host}`);
    homes.set(node.id, dir);
  }
  return homes.get(node.id);
}

const studyIdOf = (projectPath) => crypto.createHash('sha256')
  .update(isWin ? path.resolve(projectPath).toLowerCase() : path.resolve(projectPath)).digest('hex').slice(0, 12);

/**
 * The study's folder on the node: <workDir>/<name> if HydroClaw created it for
 * this study (marker with the same id), or if nothing has that name yet;
 * otherwise <workDir>/<name>-<id>. Never a folder someone else owns.
 */
export async function studyDir(node, projectPath) {
  const key = `${node.id}|${path.resolve(projectPath)}`;
  if (studyDirs.has(key)) return studyDirs.get(key);
  const home = await remoteHome(node);
  const name = path.basename(path.resolve(projectPath)).replace(/[^A-Za-z0-9._-]+/g, '_') || 'study';
  const id = studyIdOf(projectPath);
  const dir = (await bash(node, `
H=${shq(home)}; N=${shq(name)}; ID=${shq(id)}
owned() { [ -f "$1/.hydroclaw/study.json" ] && grep -q "\\"study_id\\": *\\"$ID\\"" "$1/.hydroclaw/study.json"; }
claim() { mkdir -p -- "$1/.hydroclaw" && printf '{"study_id": "%s", "name": "%s", "created": "%s", "by": "HydroClaw"}\\n' "$ID" "$N" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$1/.hydroclaw/study.json"; }
for D in "$H/$N" "$H/$N-$ID"; do if owned "$D"; then echo "$D"; exit 0; fi; done
if [ ! -e "$H/$N" ]; then claim "$H/$N" && echo "$H/$N" && exit 0; fi
D="$H/$N-$ID"
if [ ! -e "$D" ]; then claim "$D" && echo "$D" && exit 0; fi
echo "$D exists and is not this study's folder; HydroClaw will not write into it" >&2; exit 4`)).trim().split('\n').pop();
  studyDirs.set(key, dir);
  return dir;
}

/**
 * tar the relative paths under localRoot and pipe them to remoteScript on the node, which
 * extracts them. The names go to tar in a list file (-T), so long lists fit any command line.
 */
async function pushTar(node, localRoot, rels, remoteScript, excludes = []) {
  const list = path.join(os.tmpdir(), `hydroclaw-push-${process.pid}-${crypto.randomBytes(4).toString('hex')}.txt`);
  await fs.writeFile(list, rels.join('\n') + '\n');
  try {
    return await pushList(node, localRoot, list, remoteScript, excludes);
  } finally {
    await fs.rm(list, { force: true });
  }
}

function pushList(node, localRoot, list, remoteScript, excludes) {
  return new Promise((resolve, reject) => {
    const tar = spawn(TAR, ['-cf', '-', ...excludes.flatMap((e) => ['--exclude', e]), '-C', localRoot, '-T', list], { windowsHide: true });
    const sshProc = spawn(SSH, [...sshArgs(node), `bash -c ${shq(remoteScript)}`], { windowsHide: true });
    let out = '';
    let err = '';
    tar.stdout.pipe(sshProc.stdin);
    sshProc.stdout.on('data', (d) => { out += d; });
    tar.stderr.on('data', (d) => { err += d; });
    sshProc.stderr.on('data', (d) => { err += d; });
    tar.on('error', reject);
    sshProc.on('error', reject);
    const tarDone = new Promise((r) => tar.on('close', r));
    const sshDone = new Promise((r) => sshProc.on('close', r));
    Promise.all([tarDone, sshDone]).then(([tarCode, sshCode]) => (tarCode === 0 && sshCode === 0
      ? resolve(out) : reject(new Error(`Copy to ${node.host} failed (tar ${tarCode}, ssh ${sshCode}): ${err.trim().slice(-600)}`))));
  });
}

/** Copy the relative paths under the node's folder dir to localRoot (names sent on stdin to tar -T -). */
function pullTar(node, dir, rels, localRoot, lock = lockShared) {
  if (!rels.length) return Promise.resolve('');
  return new Promise((resolve, reject) => {
    const sshProc = spawn(SSH, [...sshArgs(node), `bash -c ${shq(`cd ${shq(dir)} || exit 90; ${lock(dir)}; tar -cf - -T -`)}`], { windowsHide: true });
    const tar = spawn(TAR, ['-xf', '-', '-C', localRoot], { windowsHide: true });
    sshProc.stdin.end(rels.join('\n') + '\n');
    let err = '';
    sshProc.stdout.pipe(tar.stdin);
    sshProc.stderr.on('data', (d) => { err += d; });
    tar.stderr.on('data', (d) => { err += d; });
    sshProc.on('error', reject);
    tar.on('error', reject);
    const sshDone = new Promise((r) => sshProc.on('close', r));
    const tarDone = new Promise((r) => tar.on('close', r));
    Promise.all([sshDone, tarDone]).then(([sshCode, tarCode]) => (sshCode === 0 && tarCode === 0
      ? resolve(err) : reject(new Error(`Copy from ${node.host} failed (ssh ${sshCode}, tar ${tarCode}): ${err.trim().slice(-600)}`))));
  });
}

// Missing files print nothing; the loop always succeeds.
const statLines = (rels) => `for f in ${rels.map(shq).join(' ')}; do if [ -f "$f" ]; then printf '%s\\t%s\\t%s\\n' "$f" "$(stat -c %s -- "$f")" "$(stat -c %Y -- "$f")"; fi; done; true`;

function parseStats(text) {
  const out = {};
  for (const line of String(text).split('\n')) {
    const [rel, size, mtime, sha] = line.split('\t');
    if (rel && size) out[rel] = { size: Number(size), mtime: Number(mtime), ...(sha ? { sha256: sha } : {}) };
  }
  return out;
}

// ── Where each study file lives ─────────────────────────────────────────────
const registryFile = (projectPath) => path.join(projectPath, '.hydroclaw', 'remote', 'files.json');

async function readRegistry(projectPath) {
  try { return JSON.parse(await fs.readFile(registryFile(projectPath), 'utf8')); } catch { return {}; }
}

async function writeRegistry(projectPath, reg) {
  await fs.mkdir(path.dirname(registryFile(projectPath)), { recursive: true });
  const tmp = `${registryFile(projectPath)}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(reg, null, 2));
  await fs.rename(tmp, registryFile(projectPath));
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

async function localInfo(projectPath, rel) {
  const st = await fs.stat(path.join(projectPath, rel)).catch(() => null);
  if (!st) return null;
  if (!st.isFile()) return { dir: true };
  return { size: st.size, mtimeMs: st.mtimeMs, ...(st.size <= HASH_LIMIT ? { sha256: await sha256File(path.join(projectPath, rel)) } : {}) };
}

/** Study-relative paths named by parameter values (strings, comma lists or arrays). */
function referencedPaths(projectPath, params) {
  const found = new Set();
  const visit = (v) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (v && typeof v === 'object') return Object.values(v).forEach(visit);
    if (typeof v !== 'string' || !v || v.length > 1000 || /^[a-z]+:\/\//i.test(v)) return;
    for (const part of v.split(',')) {
      const p = part.trim();
      if (!p || p.startsWith('{')) continue;
      const rel = posix(path.relative(projectPath, path.isAbsolute(p) ? p : path.join(projectPath, p)));
      if (safeRel(rel)) found.add(rel);
    }
  };
  Object.values(params || {}).forEach(visit);
  return [...found];
}

/** Absolute study paths in params become study-relative POSIX paths. */
function relativize(projectPath, params) {
  const fix = (v) => {
    if (Array.isArray(v)) return v.map(fix);
    if (typeof v !== 'string') return v;
    return v.split(',').map((part) => {
      const p = part.trim();
      if (!path.isAbsolute(p)) return part;
      const rel = posix(path.relative(projectPath, p));
      return safeRel(rel) ? rel : part;
    }).join(',');
  };
  return Object.fromEntries(Object.entries(params || {}).map(([k, v]) => [k, fix(v)]));
}

/**
 * Before a step runs: copy here any input it names that exists only on a
 * compute node (other than exceptNode, where the step runs and finds it).
 */
export async function ensureLocal(projectPath, params, { exceptNode = null } = {}) {
  if (!projectPath) return;
  const reg = await readRegistry(projectPath);
  const missing = referencedPaths(projectPath, params)
    .filter((rel) => reg[rel]?.remoteOnly && reg[rel].node !== exceptNode && !existsSync(path.join(projectPath, rel)));
  const byNode = {};
  for (const rel of missing) (byNode[reg[rel].node] ??= []).push(rel);
  for (const [nodeId, rels] of Object.entries(byNode)) {
    const node = await loadRunnableNode(nodeId);
    const dir = await studyDir(node, projectPath);
    await pullTar(node, dir, rels, projectPath);
    for (const rel of rels) {
      const info = await localInfo(projectPath, rel);
      if (reg[rel].sha256 && info?.sha256 && info.sha256 !== reg[rel].sha256) {
        throw new Error(`${rel} copied from ${node.name || node.host} does not match its recorded checksum`);
      }
      reg[rel] = { ...reg[rel], remoteOnly: false, local: info };
    }
  }
  if (missing.length) await writeRegistry(projectPath, reg);
}

// ── Runtime on the node ─────────────────────────────────────────────────────
async function dirFiles(root, rel = '') {
  const out = [];
  for (const e of await fs.readdir(path.join(root, rel), { withFileTypes: true })) {
    if (e.name === '__pycache__' || e.name.endsWith('.pyc')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...await dirFiles(root, r));
    else out.push(r);
  }
  return out.sort();
}

/** Skill and _shared at <workDir>/.hydroclaw/skills/<id>@<content hash>; pushed once, then read-only. */
async function ensureBundle(node, manifest, home) {
  const skillParent = path.dirname(manifest._dir);
  const id = path.basename(manifest._dir);
  const h = crypto.createHash('sha256');
  for (const [root, rel] of [[skillParent, id], [SKILLS_DIR, '_shared']]) {
    for (const f of await dirFiles(path.join(root, rel))) {
      h.update(`${rel}/${f}\0`);
      h.update(await fs.readFile(path.join(root, rel, f)));
    }
  }
  const bundle = `${home}/.hydroclaw/skills/${id}@${h.digest('hex').slice(0, 12)}`;
  const exists = (await bash(node, `[ -f ${shq(`${bundle}/.complete`)} ] && echo yes || echo no`)).trim() === 'yes';
  if (!exists) {
    const incoming = `${home}/.hydroclaw/skills/.incoming-${crypto.randomBytes(6).toString('hex')}`;
    const place = `mkdir -p ${shq(incoming)} && tar -xf - -C ${shq(incoming)}`;
    await pushTar(node, skillParent, [id], place);
    await pushTar(node, SKILLS_DIR, ['_shared'], place);
    // Rename into place; if another run got there first, keep theirs.
    await bash(node, `touch ${shq(`${incoming}/.complete`)}; mv -T ${shq(incoming)} ${shq(bundle)} 2>/dev/null || rm -rf -- ${shq(incoming)}`);
  }
  return { bundle, entry: `${bundle}/${id}/${manifest.entrypoint}` };
}

async function ensureRuntime(node, manifest, payload, home) {
  const { entry } = await ensureBundle(node, manifest, home);
  if (manifest.runtime === 'python') {
    // pip names (installPackages: pillow, not PIL). A payload adds packages only for runner skills
    // (dynamicPackages), and only plain names, as on this computer (skillRunner.withPayloadPackages).
    const extra = manifest.dynamicPackages && Array.isArray(payload?.packages) ? payload.packages.map(String) : [];
    const bad = extra.filter((p) => !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(p));
    if (bad.length) throw new Error(`Invalid package name(s): ${bad.join(', ')}`);
    const pkgs = [...new Set([...(manifest.installPackages || manifest.requiredRuntimePackages || []), ...extra])].sort();
    const rt = `${home}/.hydroclaw/runtime`;
    const venv = `${rt}/venv`;
    const marker = `${venv}/.hydroclaw-packages`;
    await bash(node, `
mkdir -p ${shq(rt)}; exec 9>>${shq(`${rt}/.lock`)}; if command -v flock >/dev/null; then flock -x 9; fi
[ -x ${shq(`${venv}/bin/python`)} ] || python3 -m venv ${shq(venv)} || { echo 'python3 -m venv failed: install python3-venv on the node' >&2; exit 2; }
for p in ${pkgs.map(shq).join(' ')}; do
  grep -qxF "$p" ${shq(marker)} 2>/dev/null && continue
  ${shq(`${venv}/bin/python`)} -m pip install -q "$p" && echo "$p" >> ${shq(marker)} || { echo "pip install $p failed on the node" >&2; exit 3; }
done`, { timeoutMs: 1800000 });
    return { bin: `${venv}/bin/python`, entry };
  }
  if (manifest.runtime === 'r') {
    await bash(node, 'command -v Rscript >/dev/null || { echo "Rscript is not installed on the node" >&2; exit 2; }');
    return { bin: 'Rscript', entry };
  }
  throw new Error(`${manifest.runtime} skills run on this computer only; place a Python or R step on the node`);
}

// Slurm settings come from the node's defaults and from run_plan's node_options (written by the
// agent). Each value lands on a #SBATCH line of a bash script, so only plain values are accepted:
// a newline or a shell character would add commands to the job.
const SLURM_VALUE = {
  partition: /^[A-Za-z0-9_.,-]{1,64}$/,
  time: /^(\d{1,3}-)?\d{1,3}(:\d{2}){0,2}$/,
  gpus: /^([A-Za-z0-9_-]{1,32}:)?\d{1,2}$/,
  cpus: /^\d{1,4}$/,
  mem: /^\d{1,7}[KMGT]?$/i,
  account: /^[A-Za-z0-9_.-]{1,64}$/,
};
export function checkSlurmValues(values) {
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null || v === '') continue;
    if (!SLURM_VALUE[k] || !SLURM_VALUE[k].test(String(v))) throw new Error(`Slurm ${k} '${String(v).slice(0, 40)}' is not a plain ${k} value`);
  }
}

function slurmHeader({ name, options, defaults, jobsDir }) {
  const m = { ...defaults, ...options };
  const o = {
    partition: m.partition || m.defaultPartition, time: m.time || m.defaultTime || '02:00:00', gpus: m.gpus ?? m.defaultGpus,
    cpus: m.cpus, mem: m.mem, account: m.account || m.defaultAccount,
  };
  checkSlurmValues(o);
  const lines = ['#!/bin/bash', `#SBATCH --job-name=${name}`, `#SBATCH --output=${jobsDir}/${name}-%j.out`, `#SBATCH --error=${jobsDir}/${name}-%j.err`,
    `#SBATCH --time=${o.time}`];
  if (o.partition) lines.push(`#SBATCH --partition=${o.partition}`);
  if (o.gpus) lines.push(`#SBATCH --gres=gpu:${o.gpus}`);
  if (o.cpus) lines.push(`#SBATCH --cpus-per-task=${o.cpus}`);
  if (o.mem) lines.push(`#SBATCH --mem=${o.mem}`);
  if (o.account) lines.push(`#SBATCH -A ${o.account}`);
  return lines.join('\n');
}

/** Replace the staging prefix in every string of a result (the files now sit in the study folder). */
function unstage(value, stageRel, dir) {
  if (typeof value === 'string') {
    const prefix = new RegExp(stageRel.split('/').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]') + '[\\\\/]', 'g');
    return value.split(`${dir}/`).join('').replace(prefix, '');
  }
  if (Array.isArray(value)) return value.map((v) => unstage(v, stageRel, dir));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unstage(v, stageRel, dir)]));
  return value;
}

/**
 * Run one step on a node. Returns { result, stdout, node, pushed, pulled, remoteOnly, wroteOutside }.
 * options: Slurm settings for the step (partition, time, gpus, cpus, mem, account) and pullLimitMb.
 */
/** Shell lines that prepare a node for a step: its environment modules and container engine.
 *  Both are validated when the node is saved (compute-node.js), and quoted here again. */
function nodePrelude(node) {
  const lines = [];
  if (node.modules?.length) {
    // ssh ... bash -s is not a login shell, so `module` is often undefined: source the module
    // system's init (Environment Modules or Lmod) first.
    lines.push('type module >/dev/null 2>&1 || for f in /etc/profile.d/modules.sh /etc/profile.d/lmod.sh /usr/share/lmod/lmod/init/bash /usr/share/Modules/init/bash; do [ -r "$f" ] && . "$f" && break; done');
    lines.push(`module load ${node.modules.map(shq).join(' ')} || { echo ${shq(`module load ${node.modules.join(' ')} failed on ${node.host}`)} >&2; exit 4; }`);
  }
  if (node.containerEngine) lines.push(`export HYDROCLAW_CONTAINER_ENGINE=${shq(node.containerEngine)}`);
  return lines;
}

export async function runOnNode({ nodeId, manifest, payload, projectPath, stepId, options = {}, onLine, extraEnv = {} }) {
  const node = await loadRunnableNode(nodeId);
  const home = await remoteHome(node);
  const dir = await studyDir(node, projectPath);
  const params = relativize(projectPath, payload);
  const reg = await readRegistry(projectPath);

  // Inputs: copy what the node lacks or holds in another version.
  // Where a step writes is not one of its inputs.
  const inputs = referencedPaths(projectPath, Object.fromEntries(Object.entries(params).filter(([k]) => !OUTPUT_PARAMS.has(k))));
  const local = {};
  for (const rel of inputs) local[rel] = await localInfo(projectPath, rel);
  const present = inputs.filter((rel) => local[rel]);
  const files = present.filter((rel) => !local[rel].dir);
  const remoteNow = files.length ? parseStats(await bash(node, `cd ${shq(dir)} || exit 90; ${statLines(files)}`)) : {};
  const toPush = present.filter((rel) => {
    if (local[rel].dir) return true;
    const known = reg[rel];
    const r = remoteNow[rel];
    return !(known?.node === node.id && r && known.remote && r.size === known.remote.size && r.mtime === known.remote.mtime
      && known.local && known.local.size === local[rel].size && (known.local.sha256 ?? null) === (local[rel].sha256 ?? null));
  });
  if (toPush.length) {
    const after = await pushTar(node, projectPath, toPush,
      `cd ${shq(dir)} || exit 90; ${lockShared(dir)}; tar -xf - && ${statLines(toPush.filter((r) => !local[r].dir))}`);
    const stats = parseStats(after);
    for (const rel of toPush) if (!local[rel].dir) reg[rel] = { node: node.id, local: local[rel], remote: stats[rel] || null, remoteOnly: false };
  }

  const { bin, entry } = await ensureRuntime(node, manifest, params, home);

  // Outputs go to this run's staging folder; they move into the study only if the step succeeds.
  const runId = `${String(stepId || manifest.id).replace(/[^A-Za-z0-9_-]/g, '_')}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const stageRel = `.hydroclaw/staging/${runId}`;
  const declared = [...(manifest.params?.required || []), ...(manifest.params?.optional || [])];
  const origOut = params.output_dir ?? manifest.params?.defaults?.output_dir ?? null;
  if (origOut && safeRel(posix(origOut)) && (declared.includes('output_dir') || params.output_dir)) {
    params.output_dir = `${stageRel}/${posix(origOut)}`;
  }
  const shared = `${path.posix.dirname(path.posix.dirname(entry))}/_shared`;
  const env = { ...extraEnv, HYDROCLAW_SHARED: shared, SKILL_PROJECT: dir, SKILL_PROJECT_PATH: dir, SKILL_PAYLOAD: JSON.stringify(params) };
  // A step that runs a published model image (library key <method>@container:<repo>): images live
  // in the node's work folder (not a small home quota), and a job that asks for GPUs passes them on.
  const image = /@container:/.test(String(params.method_id || ''))
    ? (await import('./methodLibrary.js').then((m) => m.libraryEntries())).find((e) => e.id === params.method_id)?.image || null : null;
  if (image) {
    env.HYDROCLAW_IMAGE_DIR = `${home}/.hydroclaw/images`;
    if (/gpu/i.test(JSON.stringify({ ...(node.slurm || {}), ...options }))) env.HYDROCLAW_CONTAINER_GPU = '1';
  }
  if (image && node.type === 'slurm') {
    // Compute nodes often have no internet: fetch and convert the image on the login node first.
    onLine?.(JSON.stringify({ type: 'progress', message: `Staging ${image.split('@')[0]} on ${node.name || node.host}` }));
    const staged = await bash(node, [...nodePrelude(node), `export HYDROCLAW_IMAGE_DIR=${shq(env.HYDROCLAW_IMAGE_DIR)}`,
      `${shq(bin)} ${shq(`${shared}/hydroclaw.py`)} stage-image ${shq(image)}`].join('\n'), { onLine, timeoutMs: 2 * 3600000 });
    if (!/"type":\s*"complete"/.test(staged)) throw new Error(`Could not stage ${image} on ${node.host}: ${staged.slice(-800)}`);
  }
  for (const [k, v] of Object.entries(params)) env[`SKILL_PARAM_${k.toUpperCase()}`] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  const argv = manifest.runtime === 'python' && manifest.payloadMode !== 'stdin' && manifest.payloadMode !== 'env' ? [entry, JSON.stringify(params)] : [entry];
  const body = [
    `cd ${shq(dir)} || exit 90`,
    lockShared(dir),
    ...nodePrelude(node),
    `mkdir -p ${shq(stageRel)}`,
    `find .hydroclaw/staging -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf -- {} + 2>/dev/null`,
    `touch ${shq(`${stageRel}/.start`)}`,
    ...Object.entries(env).map(([k, v]) => `export ${k}=${shq(v)}`),
    // The script itself arrives on stdin; the skill must not read the rest of it.
    `${[bin, ...argv].map(shq).join(' ')} ${manifest.payloadMode === 'stdin' ? '<<< "$SKILL_PAYLOAD"' : '< /dev/null'}`,
  ].join('\n');

  let stdout = '';
  let jobId = null;
  const timeoutMs = manifest.timeoutMs || 3600000;
  if (node.type === 'slurm') {
    const jobsDir = `${dir}/.hydroclaw/jobs`;
    const name = `hc-${runId}`.slice(0, 60);
    const script = `${slurmHeader({ name, options, defaults: node.slurm || {}, jobsDir })}\n\n${body}\n`;
    const scriptPath = `${jobsDir}/${runId}.sh`;
    // The job script travels base64-encoded, so no parameter value can end a here-document early.
    const b64 = Buffer.from(script).toString('base64');
    jobId = (await bash(node, `mkdir -p ${shq(jobsDir)} && printf '%s' ${shq(b64)} | base64 -d > ${shq(scriptPath)} && sbatch --parsable ${shq(scriptPath)}`)).trim().split(/[;\s]/)[0];
    if (!/^\d+$/.test(jobId)) throw new Error(`sbatch did not return a job id: ${jobId}`);
    onLine?.(JSON.stringify({ type: 'progress', message: `Slurm job ${jobId} submitted on ${node.name || node.host}` }));
    const started = Date.now();
    for (;;) {
      await sleep(POLL_MS);
      const state = (await bash(node, `squeue -h -j ${jobId} -o %T 2>/dev/null || true`)).trim();
      if (!state) break;
      onLine?.(JSON.stringify({ type: 'progress', message: `Slurm job ${jobId}: ${state}` }));
      if (state === 'RUNNING' && Date.now() - started > timeoutMs + 24 * 3600000) {
        await bash(node, `scancel ${jobId}`).catch(() => {});
        throw new Error(`Slurm job ${jobId} exceeded the step's time limit; cancelled`);
      }
    }
    const final = (await bash(node, `sacct -j ${jobId} -X -n -o State 2>/dev/null | head -1 || true`)).trim();
    stdout = await bash(node, `cat ${shq(`${jobsDir}/${name}-${jobId}.out`)} 2>/dev/null || true`);
    stdout.split('\n').filter(Boolean).forEach((l) => onLine?.(l));
    if (final && !/COMPLETED/.test(final) && !stdout.includes('"type": "error"') && !stdout.includes('"type":"error"')) {
      const errTail = await bash(node, `tail -c 1500 ${shq(`${jobsDir}/${name}-${jobId}.err`)} 2>/dev/null || true`);
      throw new Error(`Slurm job ${jobId} ended ${final}; its outputs stay in ${dir}/${stageRel}: ${errTail.trim()}`);
    }
  } else {
    try {
      stdout = await bash(node, body, { onLine, timeoutMs });
    } catch (err) {
      stdout = err.stdout || '';
      if (!stdout.includes('"type"')) throw new Error(`${err.message}; its outputs stay in ${dir}/${stageRel}`);
    }
  }

  let result = null;
  for (const line of stdout.split('\n').reverse()) {
    try {
      const parsed = JSON.parse(line);
      if (parsed?.type === 'complete' || parsed?.type === 'error') { result = parsed; break; }
    } catch {}
  }
  const nodeInfo = { id: node.id, name: node.name || node.host, type: node.type || 'direct', jobId, studyDir: dir, runId };
  if (!result || result.type === 'error') {
    return { result, stdout, node: { ...nodeInfo, staging: `${dir}/${stageRel}` }, pushed: toPush, pulled: [], remoteOnly: [], wroteOutside: [] };
  }

  // Success: move the staged files into the study folder, with their checksums.
  const moved = parseStats(await bash(node, `
cd ${shq(dir)} || exit 90
${lockShared(dir)}
S=${shq(stageRel)}
[ -d "$S" ] || exit 0
find "$S" -type f ! -name .start -printf '%P\\n' | while IFS= read -r p; do
  mkdir -p -- "$(dirname -- "$p")" && mv -f -- "$S/$p" "$p" || exit 6
  printf '%s\\t%s\\t%s\\t%s\\n' "$p" "$(stat -c %s -- "$p")" "$(stat -c %Y -- "$p")" "$(sha256sum -- "$p" | cut -d' ' -f1)"
done
case "$S" in .hydroclaw/staging/?*) rm -rf -- "$S" ;; esac`));
  result = unstage(result, stageRel, dir);

  // Files the result names outside its output folder (a skill without output_dir) are taken as they are.
  const named = referencedPaths(projectPath, Object.fromEntries(Object.entries(result).filter(([k]) => /file|files|outputs|figures|path/.test(k))))
    .filter((rel) => !moved[rel]);
  const outside = named.length ? parseStats(await bash(node, `cd ${shq(dir)} || exit 90; ${statLines(named)}`)) : {};
  const all = { ...moved, ...outside };

  const limit = (options.pullLimitMb ?? node.pullLimitMb ?? PULL_LIMIT_MB) * 1048576;
  const pulled = Object.keys(all).filter((rel) => all[rel].size <= limit);
  const remoteOnly = Object.keys(all).filter((rel) => all[rel].size > limit);
  await pullTar(node, dir, pulled, projectPath);
  for (const rel of pulled) reg[rel] = { node: node.id, remote: all[rel], local: await localInfo(projectPath, rel), remoteOnly: false, producedBy: runId };
  for (const rel of remoteOnly) reg[rel] = { node: node.id, remote: all[rel], sha256: all[rel].sha256 || null, remoteOnly: true, producedBy: runId };
  await writeRegistry(projectPath, reg);

  return {
    result, stdout, node: nodeInfo, pushed: toPush, pulled,
    remoteOnly: remoteOnly.map((rel) => ({ path: rel, size: all[rel].size, sha256: all[rel].sha256 || null })),
    wroteOutside: Object.keys(outside),
  };
}

/**
 * Sync a study folder with its folder on the node (the Compute panel). Up copies
 * the study except .hydroclaw/ and never replaces a newer file on the node; down
 * copies the named folders (default Data, Analysis, Reporting) and never
 * replaces a newer file here. Refused while a step runs in that study.
 */
export async function syncStudy({ nodeId, cwd, direction = 'up', files = [] }) {
  const node = await loadRunnableNode(nodeId);
  const dir = await studyDir(node, cwd);
  const roots = direction === 'up' ? ['.'] : (files.length ? files : ['Data', 'Analysis', 'Reporting']).map(posix).filter(safeRel);
  const remote = {};
  const listing = await bash(node, `cd ${shq(dir)} || exit 90
for r in ${roots.map(shq).join(' ')}; do
  [ -e "$r" ] && find "$r" \\( -name .hydroclaw -o -name .git -o -name node_modules -o -name __pycache__ \\) -prune -o -type f -printf '%p\\t%s\\t%T@\\n'
done; true`);
  for (const line of listing.split('\n')) {
    const [p, size, mtime] = line.split('\t');
    if (p && size) remote[p.replace(/^\.\//, '')] = { size: Number(size), mtime: Number(mtime) };
  }
  const local = {};
  for (const root of roots) {
    const abs = path.join(cwd, root);
    if (!existsSync(abs)) continue;
    for (const f of await walk(abs)) {
      const rel = posix(path.relative(cwd, f.path));
      if (safeRel(rel)) local[rel] = { size: f.size, mtime: f.mtimeMs / 1000 };
    }
  }
  // A file moves only to the side where it is missing or older; a newer copy is never replaced.
  const newer = (a, b) => !b || a.mtime > b.mtime + MTIME_SLACK_S;
  if (direction === 'up') {
    const send = Object.keys(local).filter((rel) => newer(local[rel], remote[rel]));
    const kept = Object.keys(local).filter((rel) => remote[rel] && remote[rel].mtime > local[rel].mtime + MTIME_SLACK_S);
    if (send.length) await pushTar(node, cwd, send, `cd ${shq(dir)} || exit 90; ${lockExclusive(dir)}; tar -xf -`);
    return `Copied ${send.length} files to ${node.host}:${dir}${kept.length ? `; kept ${kept.length} newer on the node (${kept.slice(0, 5).join(', ')}${kept.length > 5 ? ', ...' : ''})` : ''}`;
  }
  const get = Object.keys(remote).filter((rel) => newer(remote[rel], local[rel]));
  const kept = Object.keys(remote).filter((rel) => local[rel] && local[rel].mtime > remote[rel].mtime + MTIME_SLACK_S);
  await pullTar(node, dir, get, cwd, lockExclusive);
  return `Copied ${get.length} files from ${node.host}:${dir}${kept.length ? `; kept ${kept.length} newer here (${kept.slice(0, 5).join(', ')}${kept.length > 5 ? ', ...' : ''})` : ''}`;
}

/** Files under a folder, without HydroClaw's own and tool folders. */
async function walk(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (SYNC_EXCLUDES.includes(e.name) || e.name.endsWith('.pyc')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(full));
    else if (e.isFile()) {
      const st = await fs.stat(full);
      out.push({ path: full, size: st.size, mtimeMs: st.mtimeMs });
    }
  }
  return out;
}

/** Nodes an agent may place steps on (no credentials). */
export async function describeNodes(all) {
  return (all.nodes || []).map((n) => ({
    id: n.id, name: n.name || n.host, type: n.type || 'direct', host: n.host, workDir: n.workDir || '~',
    usableByPlans: unattended(n), active: n.id === all.activeNodeId,
    agentsAllowed: !!n.allowAgents, agentCodeAllowed: !!n.allowAgentCode,
    slurm: n.type === 'slurm' ? { partition: n.slurm?.defaultPartition || null, time: n.slurm?.defaultTime || null, gpus: n.slurm?.defaultGpus ?? null } : undefined,
    pullLimitMb: n.pullLimitMb || PULL_LIMIT_MB,
  }));
}
