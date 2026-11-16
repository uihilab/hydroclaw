import express from 'express';
import { mergeWorkflowIntoBrief } from '../utils/scope.js';
import { promises as fs } from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import os from 'os';
import crypto from 'crypto';
import { addProjectManually, getWorkspaceRootFromConfig, setWorkspaceRootInConfig } from '../projects.js';
import { IS_PLATFORM } from '../constants/config.js';
import { fileURLToPath } from 'url';

const router = express.Router();

function sanitizeGitError(message, token) {
  if (!message || !token) return message;
  return message.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '***');
}

// Default workspace root: ~/HydroClaw. Historical roots remain discoverable.
const DEFAULT_WORKSPACES_ROOT = path.join(os.homedir(), 'HydroClaw');

// Dynamic workspace root: config file > env var > HydroClaw default
export async function getWorkspacesRoot() {
  const configRoot = await getWorkspaceRootFromConfig();
  return configRoot || process.env.WORKSPACES_ROOT || DEFAULT_WORKSPACES_ROOT;
}

// Keep a synchronous fallback for backward compat (used only at import time)
export const WORKSPACES_ROOT = process.env.WORKSPACES_ROOT || DEFAULT_WORKSPACES_ROOT;

// System-critical paths that should never be used as workspace directories
export const FORBIDDEN_PATHS = [
  // Unix
  '/',
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/dev',
  '/proc',
  '/sys',
  '/var',
  '/boot',
  '/root',
  '/lib',
  '/lib64',
  '/opt',
  '/tmp',
  '/run',
  // Windows
  'C:\\Windows',
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'C:\\ProgramData',
  'C:\\System Volume Information',
  'C:\\$Recycle.Bin'
];

/**
 * Validates that a path is safe for workspace operations
 * @param {string} requestedPath - The path to validate
 * @returns {Promise<{valid: boolean, resolvedPath?: string, error?: string}>}
 */
export async function validateWorkspacePath(requestedPath) {
  try {
    // Resolve to absolute path
    let absolutePath = path.resolve(requestedPath);

    // Check if path is a forbidden system directory
    const normalizedPath = path.normalize(absolutePath);
    if (FORBIDDEN_PATHS.includes(normalizedPath) || normalizedPath === '/') {
      return {
        valid: false,
        error: 'Cannot use system-critical directories as workspace locations'
      };
    }

    // Additional check for paths starting with forbidden directories
    for (const forbidden of FORBIDDEN_PATHS) {
      if (normalizedPath === forbidden ||
          normalizedPath.startsWith(forbidden + path.sep)) {
        // Exception: /var/tmp and similar user-accessible paths might be allowed
        // but /var itself and most /var subdirectories should be blocked
        if (forbidden === '/var' &&
            (normalizedPath.startsWith('/var/tmp') ||
             normalizedPath.startsWith('/var/folders'))) {
          continue; // Allow these specific cases
        }

        return {
          valid: false,
          error: `Cannot create workspace in system directory: ${forbidden}`
        };
      }
    }

    // Try to resolve the real path (following symlinks)
    let realPath;
    try {
      // Check if path exists to resolve real path
      await fs.access(absolutePath);
      realPath = await fs.realpath(absolutePath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        // Path doesn't exist yet - check parent directory
        let parentPath = path.dirname(absolutePath);
        try {
          const parentRealPath = await fs.realpath(parentPath);

          // Reconstruct the full path with real parent
          realPath = path.join(parentRealPath, path.basename(absolutePath));
        } catch (parentError) {
          if (parentError.code === 'ENOENT') {
            // Parent doesn't exist either - use the absolute path as-is
            // We'll validate it's within allowed root
            realPath = absolutePath;
          } else {
            throw parentError;
          }
        }
      } else {
        throw error;
      }
    }

    // In OSS mode, custom paths under the user's home directory remain valid even if
    // the default suggested storage root is narrower (for example ~/HydroClaw).
    const currentWorkspacesRoot = await getWorkspacesRoot();
    const resolvedWorkspaceRoot = await fs.realpath(currentWorkspacesRoot);
    const resolvedUserHome = await fs.realpath(os.homedir());
    const allowedRoots = IS_PLATFORM ? [resolvedWorkspaceRoot] : [resolvedWorkspaceRoot, resolvedUserHome];

    const isWithinAllowedRoot = allowedRoots.some((allowedRoot) => (
      realPath.startsWith(allowedRoot + path.sep) || realPath === allowedRoot
    ));

    // Ensure the resolved path is contained within the allowed workspace root
    if (!isWithinAllowedRoot) {
      return {
        valid: false,
        error: IS_PLATFORM
          ? `Workspace path must be within the allowed workspace root: ${currentWorkspacesRoot}`
          : `Workspace path must be within your home directory or the configured workspace root: ${currentWorkspacesRoot}`
      };
    }

    // Additional symlink check for existing paths
    try {
      await fs.access(absolutePath);
      const stats = await fs.lstat(absolutePath);

      if (stats.isSymbolicLink()) {
        // Verify symlink target is also within allowed root
        const linkTarget = await fs.readlink(absolutePath);
        const resolvedTarget = path.resolve(path.dirname(absolutePath), linkTarget);
        const realTarget = await fs.realpath(resolvedTarget);

        const symlinkWithinAllowedRoot = allowedRoots.some((allowedRoot) => (
          realTarget.startsWith(allowedRoot + path.sep) || realTarget === allowedRoot
        ));

        if (!symlinkWithinAllowedRoot) {
          return {
            valid: false,
            error: 'Symlink target is outside the allowed workspace root'
          };
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      // Path doesn't exist - that's fine for new workspace creation
    }

    return {
      valid: true,
      resolvedPath: realPath
    };

  } catch (error) {
    return {
      valid: false,
      error: `Path validation failed: ${error.message}`
    };
  }
}

/**
 * Get current workspace root path
 * GET /api/projects/workspace-root
 */
router.get('/workspace-root', async (req, res) => {
  try {
    const currentRoot = await getWorkspacesRoot();
    const defaultRoot = process.env.WORKSPACES_ROOT || DEFAULT_WORKSPACES_ROOT;
    res.json({ path: currentRoot, defaultPath: defaultRoot });
  } catch (error) {
    console.error('Error getting workspace root:', error);
    res.status(500).json({ error: 'Failed to get workspace root' });
  }
});

/**
 * Set workspace root path
 * PUT /api/projects/workspace-root
 */
router.put('/workspace-root', async (req, res) => {
  try {
    const { path: newPath } = req.body;

    // If null/empty, reset to default
    if (!newPath) {
      await setWorkspaceRootInConfig(null);
      const defaultRoot = process.env.WORKSPACES_ROOT || DEFAULT_WORKSPACES_ROOT;
      return res.json({ success: true, path: defaultRoot });
    }

    const absolutePath = path.resolve(newPath);

    // Validate the path exists and is a directory
    try {
      const stats = await fs.stat(absolutePath);
      if (!stats.isDirectory()) {
        return res.status(400).json({ error: 'Path is not a directory' });
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(400).json({ error: 'Directory does not exist' });
      }
      throw error;
    }

    // Check it's not a forbidden system path
    const normalizedPath = path.normalize(absolutePath);
    if (FORBIDDEN_PATHS.includes(normalizedPath) || normalizedPath === '/') {
      return res.status(400).json({ error: 'Cannot use system-critical directories' });
    }

    await setWorkspaceRootInConfig(absolutePath);
    res.json({ success: true, path: absolutePath });
  } catch (error) {
    console.error('Error setting workspace root:', error);
    res.status(500).json({ error: 'Failed to set workspace root' });
  }
});

/**
 * Create a new workspace
 * POST /api/projects/create-workspace
 *
 * Body:
 * - workspaceType: 'existing' | 'new'
 * - path: string (workspace path)
 * - githubUrl?: string (optional, for new workspaces)
 * - githubTokenId?: number (optional, ID of stored token)
 * - newGithubToken?: string (optional, one-time token)
 */
router.post('/create-workspace', async (req, res) => {
  try {
    const { workspaceType, path: workspacePath, githubUrl, githubTokenId, newGithubToken, displayName } = req.body;

    // Validate required fields
    if (!workspaceType || !workspacePath) {
      return res.status(400).json({ error: 'workspaceType and path are required' });
    }

    if (!['existing', 'new'].includes(workspaceType)) {
      return res.status(400).json({ error: 'workspaceType must be "existing" or "new"' });
    }

    // Validate path safety before any operations
    const validation = await validateWorkspacePath(workspacePath);
    if (!validation.valid) {
      return res.status(400).json({
        error: 'Invalid workspace path',
        details: validation.error
      });
    }

    const absolutePath = validation.resolvedPath;

    // Handle existing workspace
    if (workspaceType === 'existing') {
      // Check if the path exists
      try {
        await fs.access(absolutePath);
        const stats = await fs.stat(absolutePath);

        if (!stats.isDirectory()) {
          return res.status(400).json({ error: 'Path exists but is not a directory' });
        }
      } catch (error) {
        if (error.code === 'ENOENT') {
          return res.status(404).json({ error: 'Workspace path does not exist' });
        }
        throw error;
      }

      // Add the existing workspace to the project list
      const project = await addProjectManually(absolutePath, displayName, req.user?.id);

      return res.json({
        success: true,
        project,
        message: 'Existing workspace added successfully'
      });
    }

    // Handle new workspace creation
    if (workspaceType === 'new') {
      // Create the directory if it doesn't exist
      await fs.mkdir(absolutePath, { recursive: true });

      // If GitHub URL is provided, clone the repository
      if (githubUrl) {
        let githubToken = null;

        // Get GitHub token if needed
        if (githubTokenId) {
          // Fetch token from database
          const token = await getGithubTokenById(githubTokenId, req.user.id);
          if (!token) {
            // Clean up created directory
            await fs.rm(absolutePath, { recursive: true, force: true });
            return res.status(404).json({ error: 'GitHub token not found' });
          }
          githubToken = token.github_token;
        } else if (newGithubToken) {
          githubToken = newGithubToken;
        }

        // Extract repo name from URL for the clone destination
        const normalizedUrl = githubUrl.replace(/\/+$/, '').replace(/\.git$/, '');
        const repoName = normalizedUrl.split('/').pop() || 'repository';
        const clonePath = path.join(absolutePath, repoName);

        // Check if clone destination already exists to prevent data loss
        try {
          await fs.access(clonePath);
          return res.status(409).json({
            error: 'Directory already exists',
            details: `The destination path "${clonePath}" already exists. Please choose a different location or remove the existing directory.`
          });
        } catch (err) {
          // Directory doesn't exist, which is what we want
        }

        // Clone the repository into a subfolder
        try {
          await cloneGitHubRepository(githubUrl, clonePath, githubToken);
        } catch (error) {
          // Only clean up if clone created partial data (check if dir exists and is empty or partial)
          try {
            const stats = await fs.stat(clonePath);
            if (stats.isDirectory()) {
              await fs.rm(clonePath, { recursive: true, force: true });
            }
          } catch (cleanupError) {
            // Directory doesn't exist or cleanup failed - ignore
          }
          throw new Error(`Failed to clone repository: ${error.message}`);
        }

        // Add the cloned repo path to the project list
        const project = await addProjectManually(clonePath, displayName, req.user?.id);

        return res.json({
          success: true,
          project,
          message: 'New workspace created and repository cloned successfully'
        });
      }

      // Add the new workspace to the project list (no clone)
      const project = await addProjectManually(absolutePath, displayName, req.user?.id);

      return res.json({
        success: true,
        project,
        message: 'New workspace created successfully'
      });
    }

  } catch (error) {
    console.error('Error creating workspace:', error);
    res.status(500).json({
      error: error.message || 'Failed to create workspace',
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

/**
 * Persist which Project Dashboard workflow a project was launched from, and
 * what it needs (skills/datasets/outputs), as a durable project file —
 * NOT just the one-shot chat draft queued for the very first session. That
 * draft only ever reaches the agent if the user answers it in that exact
 * first session; any later "+ New Session" in the same project, or a
 * session where the draft silently failed to apply, previously had zero
 * record of what the project was for. AGENTS.md/CLAUDE.md/GEMINI.md now
 * read this file on every "Starting a Conversation" step.
 *
 * POST /api/projects/workflow-brief
 * Body: { projectPath, workflow: { id, title, description, recipe, skills, datasets, outputs } }
 */
// ── Worked examples shipped with HydroClaw (examples/) ──────────────────────
// Each is a study folder (or a folder of study instances). Opening one copies it into the
// workspace folder (Example-<name>[-<instance>]) and adds it like an existing workspace, so the
// shipped copy never changes. The copy records the version it was made from
// (.hydroclaw/example-source.json). Opening never replaces an existing copy: the user may have run,
// changed or versioned it. When examples/ changes, the copy is marked older and the user can ask to
// update it ({ update: true }), which moves the old copy to <workspace>/.deleted. Hidden examples
// and copies kept as the user's own studies are listed in ~/.hydroclaw/examples.json.
const EXAMPLES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples');
const EXAMPLE_PREFS = path.join(os.homedir(), '.hydroclaw', 'examples.json');
const isStudyDir = (dir) => fs.access(path.join(dir, '.hydroclaw')).then(() => true, () => false);
const exampleId = (name, instance) => `${name}${instance ? `/${instance}` : ''}`;
const exampleFolder = (name, instance) => `Example-${name}${instance ? `-${instance}` : ''}`;

async function readExamplePrefs() {
  try {
    const p = JSON.parse(await fs.readFile(EXAMPLE_PREFS, 'utf8'));
    return { hidden: Array.isArray(p.hidden) ? p.hidden : [], kept: Array.isArray(p.kept) ? p.kept : [] };
  } catch {
    return { hidden: [], kept: [] };
  }
}
async function writeExamplePrefs(prefs) {
  await fs.mkdir(path.dirname(EXAMPLE_PREFS), { recursive: true });
  await fs.writeFile(EXAMPLE_PREFS, JSON.stringify(prefs, null, 2));
}

// The version of a shipped example: its question, plan and run files by name and size, so a new
// run, plan or question changes it.
async function exampleFingerprint(dir) {
  const parts = [];
  for (const sub of ['.hydroclaw/runs', '.hydroclaw/pipelines', '.hydroclaw/questions']) {
    const entries = await fs.readdir(path.join(dir, sub), { recursive: true, withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (!e.isFile()) continue;
      const full = path.join(e.parentPath || e.path || path.join(dir, sub), e.name);
      const st = await fs.stat(full).catch(() => null);
      parts.push(`${path.relative(dir, full).replace(/\\/g, '/')}:${st?.size ?? 0}`);
    }
  }
  const q = await fs.stat(path.join(dir, '.hydroclaw', 'questions.json')).catch(() => null);
  parts.push(`questions.json:${q?.size ?? 0}`);
  return crypto.createHash('sha1').update(parts.sort().join('\n')).digest('hex').slice(0, 16);
}

// Where an example sits on the map: its study area's site, else the sites its study map plotted.
async function examplePoints(dir) {
  try {
    const brief = JSON.parse(await fs.readFile(path.join(dir, 'workflow_brief.json'), 'utf8'));
    const a = brief.scope?.studyArea || {};
    if (Number.isFinite(a.lat) && Number.isFinite(a.lon)) return [[a.lat, a.lon]];
    const b = a.bbox;
    if (b && [b.west, b.south, b.east, b.north].every(Number.isFinite)) return [[(b.south + b.north) / 2, (b.west + b.east) / 2]];
  } catch { /* no brief */ }
  const runs = (await fs.readdir(path.join(dir, '.hydroclaw', 'runs')).catch(() => [])).filter((f) => /map-study-area\.json$/.test(f)).sort();
  if (!runs.length) return [];
  const text = await fs.readFile(path.join(dir, '.hydroclaw', 'runs', runs[runs.length - 1]), 'utf8').catch(() => '');
  const pts = [];
  for (const m of text.matchAll(/"lat":\s*(-?\d+(?:\.\d+)?)\s*,\s*"lon":\s*(-?\d+(?:\.\d+)?)/g)) {
    const p = [Number(m[1]), Number(m[2])];
    if (!pts.some((q) => Math.abs(q[0] - p[0]) < 0.05 && Math.abs(q[1] - p[1]) < 0.05)) pts.push(p);
    if (pts.length >= 8) break;
  }
  return pts;
}

async function listExamples() {
  const root = await getWorkspacesRoot();
  const prefs = await readExamplePrefs();
  const out = [];
  for (const e of await fs.readdir(EXAMPLES_DIR, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    const dir = path.join(EXAMPLES_DIR, e.name);
    const readme = await fs.readFile(path.join(dir, 'README.md'), 'utf8').catch(() => '');
    const title = (readme.match(/^#\s+(?:Example:\s*)?(.+)$/m) || [])[1]?.trim() || e.name;
    // The first prose paragraph of the README (not a heading, table, list or quote), without markdown.
    let description = (readme.split(/\r?\n\r?\n/).map((s) => s.trim()).find((s) => s && !/^([#|>*+-]|\d+[.)]\s|Pipeline\s)/.test(s)) || '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]+/g, '');
    const names = [];
    if (await isStudyDir(dir)) names.push('');
    else {
      for (const d of await fs.readdir(dir, { withFileTypes: true })) {
        if (d.isDirectory() && await isStudyDir(path.join(dir, d.name))) names.push(d.name);
      }
    }
    const instances = [];
    for (const inst of names) {
      const src = path.join(dir, inst);
      const id = exampleId(e.name, inst);
      const copyPath = path.join(root, exampleFolder(e.name, inst));
      let copy = null;
      if (await isStudyDir(copyPath)) {
        const mark = await fs.readFile(path.join(copyPath, '.hydroclaw', 'example-source.json'), 'utf8').then(JSON.parse, () => null);
        copy = { path: copyPath, stale: mark?.fingerprint !== await exampleFingerprint(src), kept: prefs.kept.includes(id) };
      }
      instances.push({ id, instance: inst, points: await examplePoints(src), hidden: prefs.hidden.includes(id), copy });
    }
    // What the example shows: its study's first research question, else the README's summary.
    if (names.length) {
      const qs = await fs.readFile(path.join(dir, names[0], '.hydroclaw', 'questions.json'), 'utf8').then(JSON.parse, () => null);
      description = qs?.questions?.[0]?.text || description;
    }
    if (instances.length) out.push({ name: e.name, title: title.charAt(0).toUpperCase() + title.slice(1), description: description.replace(/\s+/g, ' ').slice(0, 280), instances });
  }
  return out;
}

router.get('/examples', async (req, res) => {
  try {
    res.json({ examples: await listExamples() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/examples/open', async (req, res) => {
  try {
    const { name, instance = '', update = false } = req.body || {};
    const example = (await listExamples()).find((x) => x.name === name);
    const inst = example?.instances.find((i) => i.instance === instance);
    if (!inst) return res.status(404).json({ error: `No example '${exampleId(name, instance)}'` });
    const src = path.join(EXAMPLES_DIR, name, instance);
    const root = await getWorkspacesRoot();
    const dest = path.join(root, exampleFolder(name, instance));
    let replaced = null;
    // Only on request, and never for a copy the user kept as their own study.
    if (update && inst.copy && inst.copy.stale && !inst.copy.kept) {
      const trash = path.join(root, '.deleted');
      await fs.mkdir(trash, { recursive: true });
      replaced = path.join(trash, `${path.basename(dest)}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      await fs.rename(dest, replaced);
    }
    if (!inst.copy || replaced) {
      await fs.cp(src, dest, { recursive: true });
      await fs.writeFile(path.join(dest, '.hydroclaw', 'example-source.json'), JSON.stringify({
        example: inst.id, fingerprint: await exampleFingerprint(src), copiedAt: new Date().toISOString(),
      }, null, 2));
    }
    const project = await addProjectManually(dest, `${example.title}${instance ? ` (${instance})` : ''}`, req.user?.id);
    res.json({ success: true, project, path: dest, reused: !!inst.copy && !replaced, replaced });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Hide an example from the Examples tab, or show it again: { name, instance, hidden }.
// Keep an opened copy as one of the user's studies (listed with them, never replaced): { name, instance, kept }.
router.post('/examples/prefs', async (req, res) => {
  try {
    const { name, instance = '', hidden, kept } = req.body || {};
    if (!name) return res.status(400).json({ error: 'name is required' });
    const id = exampleId(name, instance);
    const prefs = await readExamplePrefs();
    const toggle = (list, on) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
    if (typeof hidden === 'boolean') prefs.hidden = toggle(prefs.hidden, hidden);
    if (typeof kept === 'boolean') prefs.kept = toggle(prefs.kept, kept);
    await writeExamplePrefs(prefs);
    res.json({ success: true, ...prefs });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/workflow-brief', async (req, res) => {
  try {
    const { projectPath, workflow } = req.body;

    if (!projectPath || !workflow?.id) {
      return res.status(400).json({ error: 'projectPath and workflow.id are required' });
    }

    const validation = await validateWorkspacePath(projectPath);
    if (!validation.valid) {
      return res.status(400).json({ error: 'Invalid project path', details: validation.error });
    }

    // Merge, not overwrite: relaunching a card must not wipe a scope the
    // user already confirmed (server/utils/scope.js).
    const briefPath = path.join(validation.resolvedPath, 'workflow_brief.json');
    await mergeWorkflowIntoBrief(validation.resolvedPath, workflow);
    res.json({ success: true, path: briefPath });
  } catch (error) {
    console.error('Error writing workflow brief:', error);
    res.status(500).json({ error: error.message || 'Failed to write workflow brief' });
  }
});

/**
 * Helper function to get GitHub token from database
 */
async function getGithubTokenById(tokenId, userId) {
  const { getDatabase } = await import('../database/db.js');
  const db = await getDatabase();

  const credential = await db.get(
    'SELECT * FROM user_credentials WHERE id = ? AND user_id = ? AND credential_type = ? AND is_active = 1',
    [tokenId, userId, 'github_token']
  );

  // Return in the expected format (github_token field for compatibility)
  if (credential) {
    return {
      ...credential,
      github_token: credential.credential_value
    };
  }

  return null;
}

/**
 * Clone repository with progress streaming (SSE)
 * GET /api/projects/clone-progress
 */
router.get('/clone-progress', async (req, res) => {
  const { path: workspacePath, githubUrl, githubTokenId, newGithubToken } = req.query;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (type, data) => {
    res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
  };

  try {
    if (!workspacePath || !githubUrl) {
      sendEvent('error', { message: 'workspacePath and githubUrl are required' });
      res.end();
      return;
    }

    const validation = await validateWorkspacePath(workspacePath);
    if (!validation.valid) {
      sendEvent('error', { message: validation.error });
      res.end();
      return;
    }

    const absolutePath = validation.resolvedPath;

    await fs.mkdir(absolutePath, { recursive: true });

    let githubToken = null;
    if (githubTokenId) {
      const token = await getGithubTokenById(parseInt(githubTokenId), req.user.id);
      if (!token) {
        await fs.rm(absolutePath, { recursive: true, force: true });
        sendEvent('error', { message: 'GitHub token not found' });
        res.end();
        return;
      }
      githubToken = token.github_token;
    } else if (newGithubToken) {
      githubToken = newGithubToken;
    }

    const normalizedUrl = githubUrl.replace(/\/+$/, '').replace(/\.git$/, '');
    const repoName = normalizedUrl.split('/').pop() || 'repository';
    const clonePath = path.join(absolutePath, repoName);

    // Check if clone destination already exists to prevent data loss
    try {
      await fs.access(clonePath);
      sendEvent('error', { message: `Directory "${repoName}" already exists. Please choose a different location or remove the existing directory.` });
      res.end();
      return;
    } catch (err) {
      // Directory doesn't exist, which is what we want
    }

    let cloneUrl = githubUrl;
    if (githubToken) {
      try {
        const url = new URL(githubUrl);
        url.username = githubToken;
        url.password = '';
        cloneUrl = url.toString();
      } catch (error) {
        // SSH URL or invalid - use as-is
      }
    }

    sendEvent('progress', { message: `Cloning into '${repoName}'...` });

    const gitProcess = spawn('git', ['clone', '--progress', cloneUrl, clonePath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0'
      }
    });

    let lastError = '';

    gitProcess.stdout.on('data', (data) => {
      const message = data.toString().trim();
      if (message) {
        sendEvent('progress', { message });
      }
    });

    gitProcess.stderr.on('data', (data) => {
      const message = data.toString().trim();
      lastError = message;
      if (message) {
        sendEvent('progress', { message });
      }
    });

    gitProcess.on('close', async (code) => {
      if (code === 0) {
        try {
          const project = await addProjectManually(clonePath);
          sendEvent('complete', { project, message: 'Repository cloned successfully' });
        } catch (error) {
          sendEvent('error', { message: `Clone succeeded but failed to add project: ${error.message}` });
        }
      } else {
        const sanitizedError = sanitizeGitError(lastError, githubToken);
        let errorMessage = 'Git clone failed';
        if (lastError.includes('Authentication failed') || lastError.includes('could not read Username')) {
          errorMessage = 'Authentication failed. Please check your credentials.';
        } else if (lastError.includes('Repository not found')) {
          errorMessage = 'Repository not found. Please check the URL and ensure you have access.';
        } else if (lastError.includes('already exists')) {
          errorMessage = 'Directory already exists';
        } else if (sanitizedError) {
          errorMessage = sanitizedError;
        }
        try {
          await fs.rm(clonePath, { recursive: true, force: true });
        } catch (cleanupError) {
          console.error('Failed to clean up after clone failure:', sanitizeGitError(cleanupError.message, githubToken));
        }
        sendEvent('error', { message: errorMessage });
      }
      res.end();
    });

    gitProcess.on('error', (error) => {
      if (error.code === 'ENOENT') {
        sendEvent('error', { message: 'Git is not installed or not in PATH' });
      } else {
        sendEvent('error', { message: error.message });
      }
      res.end();
    });

    req.on('close', () => {
      gitProcess.kill();
    });

  } catch (error) {
    sendEvent('error', { message: error.message });
    res.end();
  }
});

/**
 * Helper function to clone a GitHub repository
 */
function cloneGitHubRepository(githubUrl, destinationPath, githubToken = null) {
  return new Promise((resolve, reject) => {
    let cloneUrl = githubUrl;

    if (githubToken) {
      try {
        const url = new URL(githubUrl);
        url.username = githubToken;
        url.password = '';
        cloneUrl = url.toString();
      } catch (error) {
        // SSH URL - use as-is
      }
    }

    const gitProcess = spawn('git', ['clone', '--progress', cloneUrl, destinationPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0'
      }
    });

    let stdout = '';
    let stderr = '';

    gitProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    gitProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    gitProcess.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        let errorMessage = 'Git clone failed';

        if (stderr.includes('Authentication failed') || stderr.includes('could not read Username')) {
          errorMessage = 'Authentication failed. Please check your GitHub token.';
        } else if (stderr.includes('Repository not found')) {
          errorMessage = 'Repository not found. Please check the URL and ensure you have access.';
        } else if (stderr.includes('already exists')) {
          errorMessage = 'Directory already exists';
        } else if (stderr) {
          errorMessage = stderr;
        }

        reject(new Error(errorMessage));
      }
    });

    gitProcess.on('error', (error) => {
      if (error.code === 'ENOENT') {
        reject(new Error('Git is not installed or not in PATH'));
      } else {
        reject(error);
      }
    });
  });
}

// ─── Workflow State ───────────────────────────────────────────────────────────
// Per-project scientific workflow state: decisions, completed skills, blocks.
// Backed by the workflow_state table in SQLite.

/**
 * GET /api/projects/workflow?path=<project_path>
 * Returns the current workflow state for the project, or an empty scaffold.
 */
router.get('/workflow', async (req, res) => {
  const projectPath = req.query.path;
  if (!projectPath) return res.status(400).json({ error: 'path query parameter required' });

  try {
    const { getDb } = await import('../database/db.js');
    const db = await getDb();
    const row = await db.get(
      'SELECT * FROM workflow_state WHERE project_path = ?',
      [projectPath]
    );

    if (!row) {
      // Return an empty scaffold — don't write yet (lazy init on first PATCH)
      return res.json({
        project_path: projectPath,
        workflow_id: null,
        phase: 'planning',
        decisions: {},
        completed: [],
        blocked_on: null,
        outputs: {},
        updated_at: null,
      });
    }

    res.json({
      project_path: row.project_path,
      workflow_id: row.workflow_id,
      phase: row.phase,
      decisions: JSON.parse(row.decisions || '{}'),
      completed: JSON.parse(row.completed || '[]'),
      blocked_on: row.blocked_on ? JSON.parse(row.blocked_on) : null,
      outputs: JSON.parse(row.outputs || '{}'),
      updated_at: row.updated_at,
    });
  } catch (err) {
    console.error('[workflow] GET error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/projects/workflow
 * Body: { path, workflow_id?, phase?, decisions?, completed?, blocked_on?, outputs? }
 * Merges the supplied fields into the existing state (upsert).
 * - `decisions` and `outputs` are shallow-merged (existing keys preserved).
 * - `completed` is a SET union (no duplicates, never shrinks).
 * - `blocked_on` is replaced wholesale (null to clear the block).
 */
router.patch('/workflow', async (req, res) => {
  const { path: projectPath, workflow_id, phase, decisions, completed, blocked_on, outputs } = req.body;
  if (!projectPath) return res.status(400).json({ error: 'path is required' });

  try {
    const { getDb } = await import('../database/db.js');
    const db = await getDb();
    const existing = await db.get(
      'SELECT * FROM workflow_state WHERE project_path = ?',
      [projectPath]
    );

    const prev = {
      workflow_id: existing?.workflow_id || `wf-${Date.now()}`,
      phase: existing?.phase || 'planning',
      decisions: JSON.parse(existing?.decisions || '{}'),
      completed: JSON.parse(existing?.completed || '[]'),
      blocked_on: existing?.blocked_on ? JSON.parse(existing.blocked_on) : null,
      outputs: JSON.parse(existing?.outputs || '{}'),
    };

    const next = {
      workflow_id: workflow_id ?? prev.workflow_id,
      phase: phase ?? prev.phase,
      decisions: { ...prev.decisions, ...(decisions || {}) },
      completed: [...new Set([...prev.completed, ...(completed || [])])],
      blocked_on: blocked_on !== undefined ? blocked_on : prev.blocked_on,
      outputs: { ...prev.outputs, ...(outputs || {}) },
    };

    await db.run(
      `INSERT INTO workflow_state (project_path, workflow_id, phase, decisions, completed, blocked_on, outputs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(project_path) DO UPDATE SET
         workflow_id = excluded.workflow_id,
         phase       = excluded.phase,
         decisions   = excluded.decisions,
         completed   = excluded.completed,
         blocked_on  = excluded.blocked_on,
         outputs     = excluded.outputs,
         updated_at  = CURRENT_TIMESTAMP`,
      [
        projectPath,
        next.workflow_id,
        next.phase,
        JSON.stringify(next.decisions),
        JSON.stringify(next.completed),
        next.blocked_on ? JSON.stringify(next.blocked_on) : null,
        JSON.stringify(next.outputs),
      ]
    );

    res.json({ status: 'ok', workflow_id: next.workflow_id, phase: next.phase });
  } catch (err) {
    console.error('[workflow] PATCH error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/projects/workflow?path=<project_path>
 * Clears the workflow state for the project (full reset).
 */
router.delete('/workflow', async (req, res) => {
  const projectPath = req.query.path;
  if (!projectPath) return res.status(400).json({ error: 'path query parameter required' });

  try {
    const { getDb } = await import('../database/db.js');
    const db = await getDb();
    await db.run('DELETE FROM workflow_state WHERE project_path = ?', [projectPath]);
    res.json({ status: 'cleared' });
  } catch (err) {
    console.error('[workflow] DELETE error:', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;

