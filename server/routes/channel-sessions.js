import express from 'express';
import { queryClaudeSDK, abortClaudeSDKSession } from '../claude-sdk.js';
import { spawnGemini, abortGeminiSession } from '../gemini-cli.js';
import { spawn } from 'child_process';
import crypto from 'crypto';
import path from 'path';
import { WebSocket } from 'ws';

const router = express.Router();

// Store session metadata: { channelSessionId -> { projectPath, role, model, provider, claudeSessionId } }
const sessions = new Map();

router.post('/start', async (req, res) => {
  try {
    const { projectPath, role, model, provider } = req.body;
    
    if (!projectPath) {
      return res.status(400).json({ error: 'projectPath is required' });
    }

    const channelSessionId = crypto.randomUUID();

    // Store session metadata
    sessions.set(channelSessionId, { projectPath, role, model, provider });

    res.json({ channelSessionId, status: 'ready' });
  } catch (error) {
    console.error('Error in /start:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/send', async (req, res) => {
  try {
    const { channelSessionId, message, sessionId } = req.body;
    
    if (!channelSessionId || !message) {
      return res.status(400).json({ error: 'channelSessionId and message are required' });
    }

    const sessionData = sessions.get(channelSessionId);
    if (!sessionData) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const wss = req.app.locals.wss;
    if (!wss) {
      return res.status(500).json({ error: 'WebSocket server not available' });
    }

    const { projectPath, role, model, provider } = sessionData;

    let systemPromptHint = '';
    if (role === 'research') {
      systemPromptHint = 'Focus on research. The following skills are available in the project at skills/<name>/SKILL.md: hydro-precip-evaluation, hydro-drought-spi, inno-paper-writing.';
    } else if (role === 'pipeline') {
      systemPromptHint = 'Focus on building data pipelines. The following skills are available in the project at skills/<name>/SKILL.md: hydro-pipeline-planner, data-processing.';
    } else if (role === 'forecast') {
      systemPromptHint = 'Focus on hydrology forecasting. The following skills are available in the project at skills/<name>/SKILL.md: piml-forecasting, precip-intercomparison.';
    } else if (role === 'grant') {
      systemPromptHint = 'Focus on academic grant writing. The following skills are available in the project at skills/<name>/SKILL.md: research-grants, academic-researcher.';
    }

    const fullMessage = systemPromptHint ? `${systemPromptHint}\n\nUser Message: ${message}` : message;

    // Create a dummy WS object to broadcast messages
    const dummyWs = {
      send: (msgObj) => {
        const enhancedMsg = { ...msgObj, channelSessionId };
        const msgStr = JSON.stringify(enhancedMsg);
        wss.clients.forEach(client => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(msgStr);
          }
        });
      },
      setSessionId: (id) => {
        sessionData.claudeSessionId = id;
      }
    };

    const options = {
      cwd: projectPath,
      sessionId: sessionId || sessionData.claudeSessionId,
      permissionMode: 'default',
      toolsSettings: { skipPermissions: false, allowedTools: [], disallowedTools: [] },
      model
    };

    // Run asynchronously
    queryClaudeSDK(fullMessage, options, dummyWs).catch(err => {
      console.error('Claude SDK error:', err);
      dummyWs.send({ type: 'claude-error', error: err.message });
    });

    res.json({ status: 'streaming' });
  } catch (error) {
    console.error('Error in /send:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/abort', async (req, res) => {
  try {
    const { channelSessionId, claudeSessionId } = req.body;
    if (!channelSessionId || !claudeSessionId) {
      return res.status(400).json({ error: 'channelSessionId and claudeSessionId are required' });
    }

    const success = await abortClaudeSDKSession(claudeSessionId);
    if (!success) {
      return res.status(404).json({ error: 'Claude session not found' });
    }

    res.json({ status: 'aborted' });
  } catch (error) {
    console.error('Error in /abort:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/execute', async (req, res) => {
  try {
    const { channelSessionId, command, projectPath } = req.body;
    
    if (!channelSessionId || !command || !projectPath) {
      return res.status(400).json({ error: 'channelSessionId, command, and projectPath are required' });
    }

    const wss = req.app.locals.wss;
    if (!wss) {
      return res.status(500).json({ error: 'WebSocket server not available' });
    }

    const broadcast = (msgObj) => {
      const msgStr = JSON.stringify({ ...msgObj, channelSessionId });
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(msgStr);
        }
      });
    };

    const isWin = process.platform === 'win32';
    const shell = isWin ? 'cmd' : 'bash';
    const shellArg = isWin ? '/c' : '-c';

    const child = spawn(shell, [shellArg, command], { cwd: projectPath, shell: false });

    child.stdout.on('data', (chunk) => {
      broadcast({ type: 'channel_exec_output', stream: 'stdout', data: chunk.toString() });
    });

    child.stderr.on('data', (chunk) => {
      broadcast({ type: 'channel_exec_output', stream: 'stderr', data: chunk.toString() });
    });

    child.on('close', (exitCode) => {
      broadcast({ type: 'channel_exec_complete', exitCode });
    });

    child.on('error', (err) => {
      broadcast({ type: 'channel_exec_output', stream: 'stderr', data: `Error spawning command: ${err.message}` });
      broadcast({ type: 'channel_exec_complete', exitCode: -1 });
    });

    res.json({ status: 'executing' });
  } catch (error) {
    console.error('Error in /execute:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
