import express from 'express';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import fetch from 'node-fetch';
import { resolveCursorCliCommand } from '../utils/cursorCommand.js';
import { resolveClaudeCli } from '../utils/claudeCli.js';
import { agentCliHealth, antigravitySetUp, geminiBackend } from '../utils/agent-clis.js';
import { agyModelOptions } from '../gemini-cli.js';

const router = express.Router();

function checkCommandAvailable(command, args = ['--help']) {
  return new Promise((resolve) => {
    let completed = false;

    let childProcess;
    try {
      childProcess = spawn(command, args, {
        stdio: 'ignore',
        env: process.env,
        shell: process.platform === 'win32'
      });
    } catch {
      resolve(false);
      return;
    }

    const finish = (value) => {
      if (completed) return;
      completed = true;
      resolve(value);
    };

    const timeout = setTimeout(() => {
      if (!completed) {
        childProcess.kill();
      }
      finish(true);
    }, 3000);

    childProcess.on('error', (error) => {
      clearTimeout(timeout);
      if (error?.code === 'ENOENT') {
        finish(false);
        return;
      }
      finish(true);
    });

    childProcess.on('spawn', () => {
      clearTimeout(timeout);
      finish(true);
    });

    childProcess.on('close', (code) => {
      clearTimeout(timeout);
      finish(code !== 127);
    });
  });
}

function buildCliInstallHint(agent) {
  switch (agent) {
    case 'claude':
      return 'Claude Code CLI is not installed. Install it first, then retry login.';
    case 'cursor':
      return 'Cursor CLI is not installed. Install it first, then retry login.';
    case 'codex':
      return 'Codex CLI is not installed. Install it first, then retry login.';
    case 'gemini':
      return 'Install Antigravity CLI (agy), which replaced Gemini CLI for individual Google accounts in June 2026, and run it once to sign in.';
    default:
      return 'Required CLI is not installed. Install it first, then retry login.';
  }
}

function isCliMockedMissing(agent) {
  const raw = process.env.MOCK_MISSING_CLIS || '';
  return raw
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .includes(agent);
}

function buildStatusPayload(result, agent) {
  return {
    authenticated: Boolean(result.authenticated),
    email: result.email || null,
    error: result.error || null,
    cliAvailable: result.cliAvailable !== false,
    cliCommand: result.cliCommand || null,
    installHint: result.installHint || (result.cliAvailable === false ? buildCliInstallHint(agent) : null)
  };
}

router.get('/claude/status', async (req, res) => {
  try {
    const credentialsResult = await checkClaudeCredentials();

    if (credentialsResult.authenticated) {
      return res.json(buildStatusPayload({
        ...credentialsResult,
        email: credentialsResult.email || 'Authenticated',
        method: 'cli'
      }, 'claude'));
    }

    // Check for Custom API env var
    if (process.env.ANTHROPIC_AUTH_TOKEN) {
      return res.json(buildStatusPayload({
        authenticated: true,
        email: 'Custom API Connected',
        method: 'custom_api',
        cliAvailable: credentialsResult.cliAvailable,
        cliCommand: credentialsResult.cliCommand
      }, 'claude'));
    }

    return res.json(buildStatusPayload({
      authenticated: false,
      email: null,
      error: credentialsResult.error || 'Not authenticated'
    }, 'claude'));

  } catch (error) {
    console.error('Error checking Claude auth status:', error);
    res.status(500).json({
      authenticated: false,
      email: null,
      error: error.message
    });
  }
});

router.get('/cursor/status', async (req, res) => {
  try {
    const result = await checkCursorStatus();

    res.json(buildStatusPayload(result, 'cursor'));

  } catch (error) {
    console.error('Error checking Cursor auth status:', error);
    res.status(500).json({
      authenticated: false,
      email: null,
      error: error.message
    });
  }
});

router.get('/codex/status', async (req, res) => {
  try {
    const result = await checkCodexCredentials();

    res.json(buildStatusPayload(result, 'codex'));

  } catch (error) {
    console.error('Error checking Codex auth status:', error);
    res.status(500).json({
      authenticated: false,
      email: null,
      error: error.message
    });
  }
});

// Installed and published versions of every agent CLI, and notices such as a
// retired CLI (cached 12 h; ?refresh=1 checks again).
router.get('/health', async (req, res) => {
  try {
    res.json(await agentCliHealth({ refresh: req.query.refresh === '1' }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// The Gemini models the installed Antigravity CLI offers this account, for the model picker (live `agy models`).
router.get('/gemini/models', async (req, res) => {
  try {
    if ((await geminiBackend()) !== 'agy') return res.json({ models: [], source: 'gemini-cli' });
    const models = await agyModelOptions();
    const pick = models.find((m) => /flash.*-medium$/.test(m.value)) || models.find((m) => m.value.endsWith('-medium')) || models[0];
    res.json({ models, default: pick?.value || null, source: 'agy models' });
  } catch (error) {
    console.error('[ERROR] Gemini models:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.get('/gemini/status', async (req, res) => {
  try {
    const result = await checkGeminiCredentials();

    res.json(buildStatusPayload(result, 'gemini'));

  } catch (error) {
    console.error('Error checking Gemini auth status:', error);
    res.status(500).json({
      authenticated: false,
      email: null,
      error: error.message
    });
  }
});

async function checkGeminiCredentials() {
  try {
    if (isCliMockedMissing('gemini')) {
      return {
        authenticated: false,
        email: null,
        error: 'Gemini CLI not installed (mocked)',
        cliAvailable: false,
        cliCommand: 'gemini',
        installHint: buildCliInstallHint('gemini')
      };
    }

    // Antigravity CLI replaced Gemini CLI; its session lives in the OS keyring.
    if ((await geminiBackend()) === 'agy') {
      const ready = antigravitySetUp();
      return {
        authenticated: ready,
        email: ready ? 'Antigravity CLI (saved session)' : null,
        error: ready ? null : 'Run agy once in a terminal to sign in',
        cliAvailable: true,
        cliCommand: 'agy'
      };
    }

    const cliAvailable = await checkCommandAvailable('gemini');
    if (!cliAvailable) {
      return {
        authenticated: false,
        email: null,
        error: 'Gemini CLI not installed',
        cliAvailable: false,
        cliCommand: 'gemini',
        installHint: buildCliInstallHint('gemini')
      };
    }

    // Check for GOOGLE_API_KEY environment variable first
    if (process.env.GOOGLE_API_KEY) {
      return {
        authenticated: true,
        email: 'API Key (Env)',
        cliAvailable: true,
        cliCommand: 'gemini'
      };
    }

    // Check for OAuth credentials file (new Gemini CLI)
    const oauthPath = path.join(os.homedir(), '.gemini', 'oauth_creds.json');
    try {
      const content = await fs.readFile(oauthPath, 'utf8');
      const creds = JSON.parse(content);
      
      // Check for presence of refresh_token or access_token
      if (creds.refresh_token || creds.access_token) {
        let email = creds.email || 'OAuth (Config)';
        
        // Try to extract email from id_token if available
        if (!creds.email && creds.id_token) {
          try {
            const parts = creds.id_token.split('.');
            if (parts.length >= 2) {
              const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
              email = payload.email || email;
            }
          } catch (jwtError) {
            console.warn('Gemini: Failed to decode id_token', jwtError.message);
          }
        }
        
        return {
          authenticated: true,
          email: email,
          cliAvailable: true,
          cliCommand: 'gemini'
        };
      } else {
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        console.error('Gemini: Error reading oauth_creds.json', e.message);
      } else {
      }
    }

    // Fallback to legacy config file check
    const configPath = path.join(os.homedir(), '.gemini', 'config.json');
    try {
      const content = await fs.readFile(configPath, 'utf8');
      const config = JSON.parse(content);

      if (config.apiKey || config.GOOGLE_API_KEY) {
        return {
          authenticated: true,
          email: 'API Key (Config)',
          cliAvailable: true,
          cliCommand: 'gemini'
        };
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        console.error('Gemini: Error reading config.json', e.message);
      }
    }

    return {
      authenticated: false,
      email: null,
      error: 'Gemini not configured',
      cliAvailable: true,
      cliCommand: 'gemini'
    };
  } catch (error) {
    console.error('Gemini: Unexpected error during auth check', error);
    if (error.code === 'ENOENT') {
      return {
        authenticated: false,
        email: null,
        error: 'Gemini not configured',
        cliAvailable: true,
        cliCommand: 'gemini'
      };
    }
    return {
      authenticated: false,
      email: null,
      error: error.message,
      cliAvailable: true,
      cliCommand: 'gemini'
    };
  }
}

function checkClaudeCredentials() {
  const cli = resolveClaudeCli();
  // No CLI at all, or only the SDK-bundled one (which predates `auth status`):
  // the credentials file is the source of truth.
  if (!cli || cli.source === 'bundled') {
    return checkClaudeCredentialsFile({ cliAvailable: !!cli });
  }
  return new Promise((resolve) => {
    let processCompleted = false;
    let commandMissing = false;

    const timeout = setTimeout(() => {
      if (!processCompleted) {
        processCompleted = true;
        if (childProcess) {
          childProcess.kill();
        }
        // Fall back to credentials file check on timeout
        checkClaudeCredentialsFile({ cliAvailable: !commandMissing }).then(resolve);
      }
    }, 5000);

    let childProcess;
    try {
      childProcess = spawn(cli.bin, [...cli.args, 'auth', 'status', '--json'], {
        env: { ...process.env, CLAUDECODE: '' },
        shell: process.platform === 'win32'
      });
    } catch {
      clearTimeout(timeout);
      checkClaudeCredentialsFile({ cliAvailable: false }).then(resolve);
      return;
    }

    let stdout = '';
    let stderr = '';

    childProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    childProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    childProcess.on('close', (code) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);

      if (code === 0 && stdout.trim()) {
        try {
          const status = JSON.parse(stdout.trim());
          if (status.loggedIn) {
            resolve({
              authenticated: true,
              email: status.email || null
            });
            return;
          }
        } catch {
          // JSON parse failed, fall through
        }
      }

      // CLI check failed, fall back to credentials file
      checkClaudeCredentialsFile({ cliAvailable: !commandMissing }).then(resolve);
    });

    childProcess.on('error', (error) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);
      commandMissing = error?.code === 'ENOENT';
      // claude CLI not available, fall back to credentials file
      checkClaudeCredentialsFile({ cliAvailable: !commandMissing }).then(resolve);
    });
  });
}

async function checkClaudeCredentialsFile({ cliAvailable = true } = {}) {
  try {
    const credPath = path.join(os.homedir(), '.claude', '.credentials.json');
    const content = await fs.readFile(credPath, 'utf8');
    const creds = JSON.parse(content);

    const oauth = creds.claudeAiOauth;
    if (oauth && oauth.accessToken) {
      const isExpired = oauth.expiresAt && Date.now() >= oauth.expiresAt;

      if (!isExpired) {
        return {
          authenticated: true,
          email: creds.email || creds.user || null,
          cliAvailable,
          cliCommand: 'claude'
        };
      }
    }

    return {
      authenticated: false,
      email: null,
      cliAvailable,
      cliCommand: 'claude',
      error: cliAvailable ? null : 'Claude Code CLI not installed',
      installHint: cliAvailable ? null : buildCliInstallHint('claude')
    };
  } catch (error) {
    return {
      authenticated: false,
      email: null,
      cliAvailable,
      cliCommand: 'claude',
      error: cliAvailable ? null : 'Claude Code CLI not installed',
      installHint: cliAvailable ? null : buildCliInstallHint('claude')
    };
  }
}

function checkCursorStatus() {
  return new Promise((resolve) => {
    let processCompleted = false;
    const cursorCommand = resolveCursorCliCommand();

    if (!cursorCommand) {
      resolve({
        authenticated: false,
        email: null,
        error: 'Cursor CLI not installed',
        cliAvailable: false,
        cliCommand: process.env.CURSOR_CLI_PATH || 'agent',
        installHint: buildCliInstallHint('cursor')
      });
      return;
    }

    const timeout = setTimeout(() => {
      if (!processCompleted) {
        processCompleted = true;
        if (childProcess) {
          childProcess.kill();
        }
        resolve({
          authenticated: false,
          email: null,
          error: 'Command timeout'
        });
      }
    }, 5000);

    let childProcess;
    childProcess = spawn(cursorCommand, ['status'], {
      shell: process.platform === 'win32'
    });

    let stdout = '';
    let stderr = '';

    childProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    childProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    childProcess.on('close', (code) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);

      if (code === 0) {
        const emailMatch = stdout.match(/Logged in as ([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);

        if (emailMatch) {
          resolve({
            authenticated: true,
            email: emailMatch[1],
            output: stdout,
            cliAvailable: true,
            cliCommand: cursorCommand
          });
        } else if (stdout.includes('Logged in')) {
          resolve({
            authenticated: true,
            email: 'Logged in',
            output: stdout,
            cliAvailable: true,
            cliCommand: cursorCommand
          });
        } else {
          resolve({
            authenticated: false,
            email: null,
            error: 'Not logged in',
            cliAvailable: true,
            cliCommand: cursorCommand
          });
        }
      } else {
        resolve({
          authenticated: false,
          email: null,
          error: stderr || 'Not logged in',
          cliAvailable: true,
          cliCommand: cursorCommand
        });
      }
    });

    childProcess.on('error', (err) => {
      if (processCompleted) return;
      processCompleted = true;
      clearTimeout(timeout);

      resolve({
        authenticated: false,
        email: null,
        error: 'Cursor CLI not installed',
        cliAvailable: false,
        cliCommand: cursorCommand,
        installHint: buildCliInstallHint('cursor')
      });
    });
  });
}

async function checkCodexCredentials() {
  try {
    const cliAvailable = await checkCommandAvailable('codex');
    if (!cliAvailable) {
      return {
        authenticated: false,
        email: null,
        error: 'Codex CLI not installed',
        cliAvailable: false,
        cliCommand: 'codex',
        installHint: buildCliInstallHint('codex')
      };
    }

    const authPath = path.join(os.homedir(), '.codex', 'auth.json');
    const content = await fs.readFile(authPath, 'utf8');
    const auth = JSON.parse(content);

    // Tokens are nested under 'tokens' key
    const tokens = auth.tokens || {};

    // Check for valid tokens (id_token or access_token)
    if (tokens.id_token || tokens.access_token) {
      // Try to extract email from id_token JWT payload
      let email = 'Authenticated';
      if (tokens.id_token) {
        try {
          // JWT is base64url encoded: header.payload.signature
          const parts = tokens.id_token.split('.');
          if (parts.length >= 2) {
            // Decode the payload (second part)
            const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
            email = payload.email || payload.user || 'Authenticated';
          }
        } catch {
          // If JWT decoding fails, use fallback
          email = 'Authenticated';
        }
      }

      return {
        authenticated: true,
        email,
        cliAvailable: true,
        cliCommand: 'codex'
      };
    }

    // Also check for OPENAI_API_KEY as fallback auth method
    if (auth.OPENAI_API_KEY) {
      return {
        authenticated: true,
        email: 'API Key Auth',
        cliAvailable: true,
        cliCommand: 'codex'
      };
    }

    return {
      authenticated: false,
      email: null,
      error: 'No valid tokens found',
      cliAvailable: true,
      cliCommand: 'codex'
    };
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {
        authenticated: false,
        email: null,
        error: 'Codex not configured',
        cliAvailable: true,
        cliCommand: 'codex'
      };
    }
    return {
      authenticated: false,
      email: null,
      error: error.message,
      cliAvailable: true,
      cliCommand: 'codex'
    };
  }
}

router.post('/claude/verify-custom-api', async (req, res) => {
  try {
    const { baseUrl, token } = req.body;
    if (!token) return res.status(400).json({ error: 'Token is required' });

    const verifyUrl = `${baseUrl || 'https://api.anthropic.com'}/v1/messages`;
    const response = await fetch(verifyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': token,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }]
      })
    });

    // 200 = success, 401/403 = bad token, anything else with a valid JSON body means the endpoint is reachable
    if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 403)) {
      const envPath = path.join(process.cwd(), '.env');
      let envContent = '';
      try {
        envContent = await fs.readFile(envPath, 'utf8');
      } catch (e) { /* ignore if not exists */ }

      const keysToUpdate = {
        'ANTHROPIC_BASE_URL': baseUrl || 'https://api.anthropic.com',
        'ANTHROPIC_AUTH_TOKEN': token,
        'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS': '1'
      };

      const newLines = [];
      const existingKeys = new Set();
      envContent.split('\n').forEach(line => {
        const [key] = line.split('=');
        if (keysToUpdate[key.trim()]) {
          newLines.push(`${key.trim()}=${keysToUpdate[key.trim()]}`);
          existingKeys.add(key.trim());
        } else if (line.trim()) {
          newLines.push(line);
        }
      });

      Object.entries(keysToUpdate).forEach(([key, val]) => {
        if (!existingKeys.has(key)) {
          newLines.push(`${key}=${val}`);
        }
      });

      await fs.writeFile(envPath, newLines.join('\n') + '\n');

      Object.entries(keysToUpdate).forEach(([key, val]) => {
        process.env[key] = val;
      });

      return res.json({ success: true, message: 'Custom API verified and applied.' });
    } else {
      const err = await response.text();
      return res.status(response.status).json({ error: `Verification failed: ${err}` });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Check local Ollama
router.get('/ollama/status', async (req, res) => {
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch('http://localhost:11434/v1/models', { signal: ctrl.signal });
    if (r.ok) {
      const data = await r.json();
      res.json({ available: true, models: data.data?.map(m => m.id) || [] });
    } else {
      res.json({ available: false, reason: `HTTP ${r.status}` });
    }
  } catch {
    res.json({ available: false, reason: 'Ollama not running on port 11434' });
  }
});

// Check local LM Studio
router.get('/lmstudio/status', async (req, res) => {
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch('http://localhost:1234/v1/models', { signal: ctrl.signal });
    if (r.ok) {
      res.json({ available: true });
    } else {
      res.json({ available: false, reason: `HTTP ${r.status}` });
    }
  } catch {
    res.json({ available: false, reason: 'LM Studio not running on port 1234' });
  }
});

// Check cloud provider API key
router.get('/groq/status', (req, res) => {
  const key = process.env.GROQ_API_KEY;
  res.json({ available: !!key, keyConfigured: !!key });
});

router.get('/together/status', (req, res) => {
  const key = process.env.TOGETHER_API_KEY;
  res.json({ available: !!key, keyConfigured: !!key });
});

router.get('/mistral/status', (req, res) => {
  const key = process.env.MISTRAL_API_KEY;
  res.json({ available: !!key, keyConfigured: !!key });
});

router.get('/fireworks/status', (req, res) => {
  const key = process.env.FIREWORKS_API_KEY;
  res.json({ available: !!key, keyConfigured: !!key });
});

router.get('/openai-compatible/status', async (req, res) => {
  const { baseUrl } = req.query;
  if (!baseUrl) return res.json({ available: false, reason: 'No base URL provided' });
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`${baseUrl}/models`, { signal: ctrl.signal, headers: { 'Authorization': 'Bearer test' } });
    res.json({ available: r.ok, reason: r.ok ? undefined : `HTTP ${r.status}` });
  } catch (e) {
    res.json({ available: false, reason: e.message });
  }
});

// Also used by the agent preferences (server/utils/agent-prefs.js).
export { checkClaudeCredentials, checkCodexCredentials, checkGeminiCredentials };

export default router;
