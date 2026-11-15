import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import os from 'os';
import crypto from 'crypto';

const CONFIG_DIR = path.join(os.homedir(), '.hydroclaw');
const CONFIG_FILE = path.join(CONFIG_DIR, 'compute-node.json');

// ─── ID generation ───

function generateId(hint) {
  const base = hint.replace(/[^a-zA-Z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const short = base.slice(0, 20) || 'node';
  return `${short}-${crypto.randomBytes(3).toString('hex')}`;
}

// ─── Validation ───
// Host, user, port and folder end up in ssh arguments and remote shell commands; only plain
// values are stored, so none of them can carry a second command.
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*$|^\[?[0-9A-Fa-f:]{2,39}\]?$/;
const USER = /^[A-Za-z0-9._][A-Za-z0-9._-]{0,63}$/;
const WORKDIR = /^~?[A-Za-z0-9._\/ -]{0,255}$/;
// Environment modules a node loads before each step (module load ...), e.g. apptainer/1.3.4.
const MODULE = /^[A-Za-z0-9][A-Za-z0-9._+\/-]{0,79}$/;
export const CONTAINER_ENGINES = ['docker', 'podman', 'apptainer', 'singularity'];

export async function validateNodeFields({ host, user, port, workDir, type, slurm, modules, containerEngine }) {
  if (modules !== undefined) {
    if (!Array.isArray(modules) || modules.length > 20 || !modules.every((m) => MODULE.test(String(m)))) {
      throw new Error('Modules are names such as apptainer or apptainer/1.3.4 (letters, digits and . _ + - /), at most 20');
    }
  }
  if (containerEngine && !CONTAINER_ENGINES.includes(containerEngine)) throw new Error(`The container engine must be one of ${CONTAINER_ENGINES.join(', ')}`);
  if (host !== undefined && !HOST.test(host)) throw new Error(`'${String(host).slice(0, 60)}' is not a host name or IP address`);
  if (user !== undefined && !USER.test(user)) throw new Error(`'${String(user).slice(0, 40)}' is not a plain user name`);
  if (port !== undefined && !(Number.isInteger(Number(port)) && port >= 1 && port <= 65535)) throw new Error('Port must be between 1 and 65535');
  if (workDir !== undefined && (!WORKDIR.test(workDir) || workDir.split('/').includes('..'))) throw new Error('The work folder may hold letters, digits, spaces and . _ - / (and ~ at the start), and no ..');
  if (type !== undefined && !['direct', 'slurm'].includes(type)) throw new Error(`Unknown node type '${type}'`);
  if (slurm) {
    const { checkSlurmValues } = await import('./utils/remoteRun.js');
    checkSlurmValues({ partition: slurm.defaultPartition, time: slurm.defaultTime, gpus: slurm.defaultGpus, account: slurm.defaultAccount });
  }
}

// How HydroClaw reaches the node. No password and no private key is ever stored:
//   agent    the key sits (passphrase-protected) in the SSH agent; nothing is on disk here
//   keyfile  the path of a key file the user keeps (ideally passphrase-free only for this node)
//   none     the terminal only: ssh asks the user for the password
export async function authFields({ authType, keyPath }) {
  if (authType === 'agent') return { auth: 'agent' };
  if (authType === 'none') return { auth: 'none' };
  if (authType !== 'keyfile') throw new Error(`Unknown authentication '${authType}'`);
  const p = String(keyPath || '').trim();
  if (!p || p.includes('BEGIN') || /[\r\n]/.test(p)) throw new Error('Give the path of the key file (keys are not pasted or stored by HydroClaw)');
  const st = await fs.stat(p).catch(() => null);
  if (!st?.isFile()) throw new Error(`No key file at ${p}`);
  return { auth: 'keyfile', keyPath: path.resolve(p) };
}

// ─── Config storage (multi-node) ───

async function loadRawConfig() {
  try {
    const data = await fs.readFile(CONFIG_FILE, 'utf8');
    return JSON.parse(data);
  } catch (e) {
    return { nodes: [], activeNodeId: null };
  }
}

async function migrateIfNeeded(data) {
  // Passwords are no longer stored; drop any an earlier version saved.
  if (Array.isArray(data.nodes) && data.nodes.some((n) => n.password)) {
    data.nodes = data.nodes.map(({ password, ...n }) => n);
    await saveRawConfig(data);
  }
  if (data.host && !data.nodes) {
    // Old single-node format → migrate
    const id = generateId(data.host);
    const node = {
      id,
      name: data.host,
      host: data.host,
      user: data.user,
      workDir: data.workDir || '~',
      type: 'direct',
    };
    if (data.keyPath) node.keyPath = data.keyPath;
    const migrated = { nodes: [node], activeNodeId: id };
    await saveRawConfig(migrated);
    return migrated;
  }
  return data;
}

async function saveRawConfig(config) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
}

// ─── Public config API ───

export async function loadAllNodes() {
  const raw = await loadRawConfig();
  const config = await migrateIfNeeded(raw);
  return config;
}

export async function loadNodeConfig(nodeId) {
  const config = await loadAllNodes();
  const node = config.nodes.find(n => n.id === nodeId);
  if (!node) throw new Error(`Node "${nodeId}" not found`);
  return node;
}

export async function getActiveNode() {
  const config = await loadAllNodes();
  if (!config.activeNodeId || config.nodes.length === 0) return null;
  return config.nodes.find(n => n.id === config.activeNodeId) || config.nodes[0] || null;
}

export async function saveNode(nodeConfig) {
  const config = await loadAllNodes();
  const idx = config.nodes.findIndex(n => n.id === nodeConfig.id);
  if (idx >= 0) {
    config.nodes[idx] = nodeConfig;
  } else {
    config.nodes.push(nodeConfig);
  }
  if (!config.activeNodeId || config.nodes.length === 1) {
    config.activeNodeId = nodeConfig.id;
  }
  await saveRawConfig(config);
  return nodeConfig;
}

export async function deleteNode(nodeId) {
  const config = await loadAllNodes();
  config.nodes = config.nodes.filter(n => n.id !== nodeId);
  if (config.activeNodeId === nodeId) {
    config.activeNodeId = config.nodes.length > 0 ? config.nodes[0].id : null;
  }
  await saveRawConfig(config);
}

export async function setActiveNode(nodeId) {
  const config = await loadAllNodes();
  const node = config.nodes.find(n => n.id === nodeId);
  if (!node) throw new Error(`Node "${nodeId}" not found`);
  config.activeNodeId = nodeId;
  await saveRawConfig(config);
  return node;
}

// Backward-compatible: returns active node config (flat object)
export async function loadConfig() {
  return await getActiveNode() || {};
}

export async function isComputeConfigured() {
  try {
    const node = await getActiveNode();
    return !!(node && node.host && node.user && (node.keyPath || node.auth === 'agent'));
  } catch {
    return false;
  }
}

// ─── Shell execution helpers ───

// Execute an SSH command on a node: ssh without a local shell, BatchMode, and the host key
// pinned on first use (remoteRun.ssh). A node without a key is reachable only from the terminal,
// where the user types the password into ssh itself.
async function execSsh(nodeConfig, remoteCmd) {
  const { ssh, unattended } = await import('./utils/remoteRun.js');
  if (!unattended(nodeConfig)) throw new Error('This node has no key: use the SSH agent or a key file, or the terminal, where ssh asks for the password');
  return (await ssh(nodeConfig, remoteCmd, { timeoutMs: 120000 })).trim();
}

// ─── Helper: resolve node config from optional nodeId ───

async function resolveNode(nodeId) {
  if (nodeId) {
    return await loadNodeConfig(nodeId);
  }
  const active = await getActiveNode();
  if (!active) throw new Error('No compute node configured. Please add a node first.');
  return active;
}

// ─── Main ComputeNode API ───

export const ComputeNode = {
  // Configure / save a node
  async configure({ id, name, host, user, authType = 'agent', keyPath, workDir = '~', type = 'direct', slurm, port, allowAgents = false, allowAgentCode = false, modules = [], containerEngine = '' }) {
    await validateNodeFields({ host, user, port: port || 22, workDir, type, slurm: type === 'slurm' ? slurm : undefined, modules, containerEngine });
    const nodeId = id || generateId(host);
    const node = {
      id: nodeId,
      name: name || host,
      host,
      user,
      port: port || 22,
      workDir,
      type,
      allowAgents: !!allowAgents,
      allowAgentCode: !!allowAgentCode,
      ...(await authFields({ authType, keyPath })),
    };

    if (type === 'slurm' && slurm) {
      node.slurm = slurm;
    }
    // Container steps on this node: modules to load first, and the engine to use (else the first found).
    if (modules.length) node.modules = modules.map(String);
    if (containerEngine) node.containerEngine = containerEngine;

    await saveNode(node);
    return `Configuration saved for ${node.user}@${node.host} (${nodeId})`;
  },

  // Sync a study with its folder on the node: tar over ssh, keeping newer files on either side
  // (server/utils/remoteRun.js). Needs an SSH key.
  async sync({ nodeId, direction = 'up', files = [], cwd }) {
    const config = await resolveNode(nodeId);
    const { syncStudy, unattended } = await import('./utils/remoteRun.js');
    if (!unattended(config)) throw new Error("Sync needs the SSH agent or a key file for the node (Settings → Compute)");
    return syncStudy({ nodeId: config.id, cwd, direction, files });
  },

  // Run a command on a node
  async run({ nodeId, command, cwd, skipSync = false }) {
    const config = await resolveNode(nodeId);

    if (cwd && !skipSync) {
      await this.sync({ nodeId: config.id, direction: 'up', cwd });
      const { studyDir } = await import('./utils/remoteRun.js');
      return await execSsh(config, `cd ${shq(await studyDir(config, cwd))} && ${command}`);
    } else {
      return await execSsh(config, command);
    }
  },

  // ─── Slurm-specific methods ───

  // Get partition info
  async sinfo({ nodeId }) {
    const config = await resolveNode(nodeId);
    if (config.type !== 'slurm') throw new Error('Node is not a Slurm cluster');
    const output = await execSsh(config, 'sinfo --format="%P %a %l %D %G" --noheader');
    // Parse into structured data
    const partitions = output.split('\n').filter(Boolean).map(line => {
      const parts = line.trim().split(/\s+/);
      const name = parts[0]?.replace('*', '') || '';
      const isDefault = parts[0]?.endsWith('*') || false;
      return {
        name,
        isDefault,
        available: parts[1] || '',
        timeLimit: parts[2] || '',
        nodes: parts[3] || '',
        gres: parts[4] || '',
      };
    });
    return partitions;
  },

  // Get job queue
  async squeue({ nodeId }) {
    const config = await resolveNode(nodeId);
    if (config.type !== 'slurm') throw new Error('Node is not a Slurm cluster');
    const output = await execSsh(config, `squeue -u ${shq(config.user)} --format="%i %j %P %T %M %l %D %R" --noheader`);
    if (!output.trim()) return [];
    const jobs = output.split('\n').filter(Boolean).map(line => {
      const parts = line.trim().split(/\s+/);
      return {
        jobId: parts[0] || '',
        name: parts[1] || '',
        partition: parts[2] || '',
        state: parts[3] || '',
        elapsed: parts[4] || '',
        timeLimit: parts[5] || '',
        nodes: parts[6] || '',
        reason: parts.slice(7).join(' ') || '',
      };
    });
    return jobs;
  },

  // Interactive GPU allocation (salloc + srun)
  async salloc({ nodeId, partition, time, gpus, account, command }) {
    const config = await resolveNode(nodeId);
    if (config.type !== 'slurm') throw new Error('Node is not a Slurm cluster');

    const defaults = config.slurm || {};
    const p = partition || defaults.defaultPartition;
    const t = time || defaults.defaultTime || '00:30:00';
    const g = gpus ?? defaults.defaultGpus ?? 1;
    const a = account || defaults.defaultAccount;
    const { checkSlurmValues } = await import('./utils/remoteRun.js');
    checkSlurmValues({ partition: p, time: t, gpus: g, account: a });

    let sallocCmd = 'salloc';
    if (p) sallocCmd += ` --partition=${p}`;
    sallocCmd += ` --time=${t}`;
    sallocCmd += ` --gres=gpu:${g}`;
    if (a) sallocCmd += ` -A ${a}`;

    if (command) {
      sallocCmd += ` srun ${command}`;
    }

    return await execSsh(config, sallocCmd);
  },

  // Submit batch job
  async sbatch({ nodeId, rawScript, script, partition, time, gpus, account, jobName }) {
    const config = await resolveNode(nodeId);
    if (config.type !== 'slurm') throw new Error('Node is not a Slurm cluster');

    let sbatchScript;

    if (rawScript) {
      // User provided the full script with #SBATCH directives — use as-is
      sbatchScript = rawScript;
    } else {
      // Auto-generate headers + append user script body
      const defaults = config.slurm || {};
      const p = partition || defaults.defaultPartition;
      const t = time || defaults.defaultTime || '02:00:00';
      const g = gpus ?? defaults.defaultGpus ?? 1;
      const a = account || defaults.defaultAccount;
      const name = jobName || 'hydroclaw-job';
      const { checkSlurmValues } = await import('./utils/remoteRun.js');
      checkSlurmValues({ partition: p, time: t, gpus: g, account: a });
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw new Error('The job name may hold letters, digits and . _ -');

      sbatchScript = '#!/bin/bash\n';
      sbatchScript += `#SBATCH --job-name=${name}\n`;
      if (p) sbatchScript += `#SBATCH --partition=${p}\n`;
      sbatchScript += `#SBATCH --time=${t}\n`;
      sbatchScript += `#SBATCH --gres=gpu:${g}\n`;
      if (a) sbatchScript += `#SBATCH -A ${a}\n`;
      sbatchScript += `#SBATCH --output=${name}-%j.out\n`;
      sbatchScript += `#SBATCH --error=${name}-%j.err\n`;
      sbatchScript += '\n';
      sbatchScript += script;
    }

    // Write script to remote via base64 to preserve newlines and special chars
    let dir = null;
    if (config.keyPath) { const { remoteHome } = await import('./utils/remoteRun.js'); dir = await remoteHome(config); }
    const scriptPath = shq(`${dir ? `${dir}/` : ''}.hydroclaw-sbatch-${Date.now()}.sh`);
    const b64 = Buffer.from(sbatchScript).toString('base64');
    const remoteCmd = `echo '${b64}' | base64 -d > ${scriptPath} && chmod +x ${scriptPath} && sbatch ${scriptPath} && rm -f ${scriptPath}`;
    return await execSsh(config, remoteCmd);
  },

  // Cancel a job
  async scancel({ nodeId, jobId }) {
    const config = await resolveNode(nodeId);
    if (config.type !== 'slurm') throw new Error('Node is not a Slurm cluster');
    if (!/^\d+(_\d+)?$/.test(String(jobId))) throw new Error(`'${String(jobId).slice(0, 20)}' is not a Slurm job id`);
    return await execSsh(config, `scancel ${jobId}`);
  },
};
