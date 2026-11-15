import express from 'express';
import { ComputeNode, loadAllNodes, loadNodeConfig, saveNode, deleteNode, setActiveNode, getActiveNode, isComputeConfigured, validateNodeFields, authFields } from '../compute-node.js';

const router = express.Router();

// ─── Multi-node CRUD ───

// GET /api/compute/nodes - Get all nodes (passwords masked)
router.get('/nodes', async (req, res) => {
  try {
    const config = await loadAllNodes();
    const nodes = (config.nodes || []).map(({ password, ...n }) => n);
    res.json({ nodes, activeNodeId: config.activeNodeId });
  } catch (error) {
    console.error('Error loading compute nodes:', error);
    res.status(500).json({ error: 'Failed to load nodes' });
  }
});

// POST /api/compute/nodes - Add a new node
router.post('/nodes', async (req, res) => {
  try {
    const { name, host, user, authType, keyPath, workDir, type, slurm, port, allowAgents, allowAgentCode, modules, containerEngine } = req.body;
    if (!host?.trim()) return res.status(400).json({ error: 'Host is required' });
    if (!user?.trim()) return res.status(400).json({ error: 'Username is required' });
    const parsedPort = parseInt(port) || 22;
    if (parsedPort < 1 || parsedPort > 65535) return res.status(400).json({ error: 'Port must be between 1 and 65535' });

    const result = await ComputeNode.configure({
      name: name?.trim() || host.trim(),
      host: host.trim(),
      user: user.trim(),
      authType: authType || 'agent',
      keyPath,
      workDir: (workDir || '~').trim(),
      type: type || 'direct',
      slurm: slurm || undefined,
      port: parsedPort,
      allowAgents: allowAgents === true,
      allowAgentCode: allowAgentCode === true,
      // "apptainer/1.3 cuda" or ["apptainer/1.3", "cuda"]: environment modules loaded before each step
      modules: Array.isArray(modules) ? modules : String(modules || '').split(/[\s,]+/).filter(Boolean),
      containerEngine: containerEngine || '',
    });

    res.json({ success: true, message: result });
  } catch (error) {
    console.error('Error adding compute node:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/compute/nodes/:id - Update a node
router.put('/nodes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await loadNodeConfig(id);
    const { name, host, user, authType, keyPath, workDir, type, slurm, port, allowAgents, allowAgentCode, modules, containerEngine } = req.body;
    if (port !== undefined) {
      const parsedPort = parseInt(port);
      if (!parsedPort || parsedPort < 1 || parsedPort > 65535) return res.status(400).json({ error: 'Port must be between 1 and 65535' });
    }

    const { password: _dropped, keyPath: oldKeyPath, auth: oldAuth, ...rest } = existing;
    const updated = {
      ...rest,
      name: name?.trim() || existing.name,
      host: host?.trim() || existing.host,
      user: user?.trim() || existing.user,
      port: port !== undefined ? (parseInt(port) || 22) : (existing.port || 22),
      workDir: (workDir || existing.workDir || '~').trim(),
      type: type || existing.type || 'direct',
      allowAgents: allowAgents === undefined ? !!existing.allowAgents : allowAgents === true,
      allowAgentCode: allowAgentCode === undefined ? !!existing.allowAgentCode : allowAgentCode === true,
      modules: modules === undefined ? (existing.modules || [])
        : Array.isArray(modules) ? modules : String(modules || '').split(/[\s,]+/).filter(Boolean),
      containerEngine: containerEngine === undefined ? (existing.containerEngine || '') : (containerEngine || ''),
      ...(authType
        ? await authFields({ authType, keyPath: keyPath || (authType === 'keyfile' ? oldKeyPath : undefined) })
        : { ...(oldAuth ? { auth: oldAuth } : {}), ...(oldKeyPath ? { keyPath: oldKeyPath } : {}) }),
    };

    await validateNodeFields({ host: updated.host, user: updated.user, port: updated.port, workDir: updated.workDir, type: updated.type, slurm: type === 'slurm' ? slurm : undefined,
      modules: updated.modules, containerEngine: updated.containerEngine });
    if (!updated.modules.length) delete updated.modules;
    if (!updated.containerEngine) delete updated.containerEngine;

    // Slurm config
    if (type === 'slurm' && slurm) {
      updated.slurm = slurm;
    } else if (type !== 'slurm') {
      delete updated.slurm;
    }

    await saveNode(updated);
    res.json({ success: true, message: `Node "${updated.name}" updated` });
  } catch (error) {
    console.error('Error updating compute node:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/compute/nodes/:id - Delete a node
router.delete('/nodes/:id', async (req, res) => {
  try {
    await deleteNode(req.params.id);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting compute node:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/compute/nodes/:id/active - Set as active node
router.post('/nodes/:id/active', async (req, res) => {
  try {
    const node = await setActiveNode(req.params.id);
    const { password, ...safe } = node;
    res.json({ success: true, node: safe });
  } catch (error) {
    console.error('Error setting active node:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/compute/nodes/:id/test - Test connection to a node
router.post('/nodes/:id/test', async (req, res) => {
  try {
    const output = await ComputeNode.run({
      nodeId: req.params.id,
      command: 'echo "=== Connection OK ===" && uname -a && echo "=== GPU Info ===" && (nvidia-smi 2>/dev/null || echo "No GPU detected") && echo "=== Slurm ===" && (sinfo --version 2>/dev/null || echo "No Slurm")'
        // Container engines a container step can use on this node (compute/skills/_shared/hydroclaw.py run_container).
        + ' && echo "=== Containers ===" && found=0; for e in docker podman apptainer singularity; do if command -v $e >/dev/null 2>&1; then found=1; v=$($e --version 2>/dev/null | head -1); if [ "$e" = docker ] || [ "$e" = podman ]; then $e info >/dev/null 2>&1 && echo "$v (engine running)" || echo "$v (installed; engine not reachable for this user)"; else echo "$v"; fi; fi; done; [ $found = 1 ] || echo "No container engine: container steps cannot run here"',
      skipSync: true,
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error testing compute node:', error);
    res.json({ success: false, error: error.message });
  }
});

// POST /api/compute/nodes/:id/sync - Sync code
router.post('/nodes/:id/sync', async (req, res) => {
  try {
    const { direction = 'up', cwd, files } = req.body;
    if (!cwd) return res.status(400).json({ error: 'Working directory (cwd) is required' });

    const output = await ComputeNode.sync({
      nodeId: req.params.id,
      direction,
      cwd,
      files: files || [],
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error syncing compute node:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/compute/nodes/:id/run - Run command on node
router.post('/nodes/:id/run', async (req, res) => {
  try {
    const { command, cwd, skipSync = false } = req.body;
    if (!command?.trim()) return res.status(400).json({ error: 'Command is required' });

    const output = await ComputeNode.run({
      nodeId: req.params.id,
      command: command.trim(),
      cwd: cwd || undefined,
      skipSync,
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error running command:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── Slurm endpoints ───

// GET /api/compute/nodes/:id/slurm/info - Get partition info
router.get('/nodes/:id/slurm/info', async (req, res) => {
  try {
    const partitions = await ComputeNode.sinfo({ nodeId: req.params.id });
    res.json({ success: true, partitions });
  } catch (error) {
    console.error('Error getting sinfo:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/compute/nodes/:id/slurm/queue - Get job queue
router.get('/nodes/:id/slurm/queue', async (req, res) => {
  try {
    const jobs = await ComputeNode.squeue({ nodeId: req.params.id });
    res.json({ success: true, jobs });
  } catch (error) {
    console.error('Error getting squeue:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/compute/nodes/:id/slurm/salloc - Interactive GPU allocation
router.post('/nodes/:id/slurm/salloc', async (req, res) => {
  try {
    const { partition, time, gpus, account, command } = req.body;
    const output = await ComputeNode.salloc({
      nodeId: req.params.id,
      partition, time, gpus, account, command,
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error running salloc:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/compute/nodes/:id/slurm/sbatch - Submit batch job
router.post('/nodes/:id/slurm/sbatch', async (req, res) => {
  try {
    const { rawScript, script, partition, time, gpus, account, jobName } = req.body;
    if (!rawScript?.trim() && !script?.trim()) return res.status(400).json({ error: 'Script content is required' });

    const output = await ComputeNode.sbatch({
      nodeId: req.params.id,
      rawScript: rawScript?.trim() || undefined,
      script: script?.trim() || undefined,
      partition, time, gpus, account, jobName,
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error submitting sbatch:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/compute/nodes/:id/slurm/cancel/:jobId - Cancel a job
router.post('/nodes/:id/slurm/cancel/:jobId', async (req, res) => {
  try {
    const output = await ComputeNode.scancel({
      nodeId: req.params.id,
      jobId: req.params.jobId,
    });
    res.json({ success: true, output });
  } catch (error) {
    console.error('Error cancelling job:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── Backward-compatible endpoints (use active node) ───

router.get('/config', async (req, res) => {
  try {
    const node = await getActiveNode();
    if (!node) {
      return res.json({ configured: false, host: '', user: '', workDir: '~', authType: 'key', keyPath: '', hasPassword: false });
    }
    res.json({
      configured: !!(node.host && node.user && (node.keyPath || node.auth === 'agent')),
      host: node.host || '',
      user: node.user || '',
      workDir: node.workDir || '~',
      authType: node.auth || (node.keyPath ? 'keyfile' : 'none'),
      keyPath: node.keyPath || '',
      type: node.type || 'direct',
      nodeId: node.id,
    });
  } catch (error) {
    console.error('Error loading compute config:', error);
    res.status(500).json({ error: 'Failed to load configuration' });
  }
});

router.post('/configure', async (req, res) => {
  try {
    const { host, user, authType, keyPath, workDir } = req.body;
    if (!host?.trim()) return res.status(400).json({ error: 'Host is required' });
    if (!user?.trim()) return res.status(400).json({ error: 'Username is required' });

    const message = await ComputeNode.configure({
      host: host.trim(),
      user: user.trim(),
      authType: authType || 'agent',
      keyPath,
      workDir: (workDir || '~').trim(),
    });
    res.json({ success: true, message });
  } catch (error) {
    console.error('Error saving compute config:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/test', async (req, res) => {
  try {
    const configured = await isComputeConfigured();
    if (!configured) return res.status(400).json({ success: false, error: 'Not configured' });

    const output = await ComputeNode.run({
      command: 'echo "=== Connection OK ===" && uname -a && echo "=== GPU Info ===" && (nvidia-smi 2>/dev/null || echo "No GPU detected")',
      skipSync: true,
    });
    res.json({ success: true, output });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

router.post('/sync', async (req, res) => {
  try {
    const { direction = 'up', cwd, files } = req.body;
    if (!cwd) return res.status(400).json({ error: 'Working directory (cwd) is required' });
    const output = await ComputeNode.sync({ direction, cwd, files: files || [] });
    res.json({ success: true, output });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/run', async (req, res) => {
  try {
    const { command, cwd, skipSync = false } = req.body;
    if (!command?.trim()) return res.status(400).json({ error: 'Command is required' });
    const output = await ComputeNode.run({ command: command.trim(), cwd: cwd || undefined, skipSync });
    res.json({ success: true, output });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/status', async (req, res) => {
  try {
    const node = await getActiveNode();
    const configured = !!(node && node.host && node.user && (node.keyPath || node.auth === 'agent'));
    res.json({
      configured,
      host: node?.host || '',
      user: node?.user || '',
      workDir: node?.workDir || '~',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to check status' });
  }
});

export default router;
