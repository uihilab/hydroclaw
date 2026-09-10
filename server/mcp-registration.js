/**
 * server/mcp-registration.js
 * ───────────────────────────
 * Registers the HydroClaw MCP server (core/src/mcp_server.ts, exposing the
 * `execute_hydro_task` tool) with each of the three agent backends so it's
 * actually reachable during a live chat session, instead of sitting unused.
 *
 * - Claude: registered per-project (local scope), at project-creation time.
 * - Codex: no per-project MCP scoping exists in this app today, so it's
 *   registered once, globally, at server startup.
 * - Gemini: same as Codex (global, at startup) — there was no existing
 *   plumbing for Gemini MCP servers at all, so this also owns the
 *   ~/.gemini/settings.json writer.
 *
 * All three point at the same command, so the tool always sees a consistent
 * implementation regardless of which agent called it.
 */

import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import TOML from '@iarna/toml';
import { fileURLToPath } from 'url';
import { addClaudeMcpServerViaCli } from './routes/mcp.js';
import { addCodexMcpServerViaCli } from './routes/codex.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_ENTRYPOINT = path.join(__dirname, '..', 'core', 'src', 'mcp_server.ts');
const MCP_SERVER_NAME = 'hydroclaw';

function mcpCommand() {
  return { command: 'npx', args: ['tsx', MCP_SERVER_ENTRYPOINT] };
}

function hydroclawEnv() {
  return {
    HYDROCLAW_SERVER_URL: process.env.HYDROCLAW_SERVER_URL || `http://localhost:${process.env.PORT || 3001}`,
    HYDROCLAW_INTERNAL_TOKEN: process.env.HYDROCLAW_INTERNAL_TOKEN || '',
  };
}

/** Register (idempotently) the HydroClaw MCP server for one project, Claude-side. */
export async function registerHydroclawMcpForProject(projectPath) {
  if (!projectPath) return;

  try {
    const claudeConfigPath = path.join(os.homedir(), '.claude.json');
    const raw = await fs.readFile(claudeConfigPath, 'utf8').catch(() => null);
    if (raw) {
      const config = JSON.parse(raw);
      const existing = config?.claudeProjects?.[projectPath]?.mcpServers?.[MCP_SERVER_NAME];
      if (existing) return; // already registered for this project
    }

    const { command, args } = mcpCommand();
    const result = await addClaudeMcpServerViaCli({
      name: MCP_SERVER_NAME,
      command,
      args,
      env: hydroclawEnv(),
      scope: 'local',
      projectPath,
    });

    if (!result.success) {
      console.warn(`[mcp-registration] Failed to register HydroClaw MCP server for ${projectPath}:`, result.details || result.error);
    }
  } catch (error) {
    console.warn(`[mcp-registration] Error registering HydroClaw MCP server for ${projectPath}:`, error.message);
  }
}

async function registerForCodex() {
  try {
    const configPath = path.join(os.homedir(), '.codex', 'config.toml');
    const raw = await fs.readFile(configPath, 'utf8').catch(() => null);
    if (raw) {
      const config = TOML.parse(raw);
      if (config?.mcp_servers?.[MCP_SERVER_NAME]) return; // already registered
    }

    const { command, args } = mcpCommand();
    const result = await addCodexMcpServerViaCli({ name: MCP_SERVER_NAME, command, args, env: hydroclawEnv() });
    if (!result.success) {
      console.warn('[mcp-registration] Failed to register HydroClaw MCP server for Codex:', result.details || result.error);
    } else {
      console.log('[mcp-registration] Registered HydroClaw MCP server for Codex');
    }
  } catch (error) {
    console.warn('[mcp-registration] Error registering HydroClaw MCP server for Codex:', error.message);
  }
}

async function registerForGemini() {
  try {
    const settingsPath = path.join(os.homedir(), '.gemini', 'settings.json');
    let settings = {};
    try {
      settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    } catch {
      // No settings file yet, or unreadable — start fresh.
      settings = {};
    }

    if (settings?.mcpServers?.[MCP_SERVER_NAME]) return; // already registered

    const { command, args } = mcpCommand();
    settings.mcpServers = {
      ...(settings.mcpServers || {}),
      [MCP_SERVER_NAME]: { command, args, env: hydroclawEnv() },
    };

    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2));
    console.log('[mcp-registration] Registered HydroClaw MCP server for Gemini CLI');
  } catch (error) {
    console.warn('[mcp-registration] Error registering HydroClaw MCP server for Gemini:', error.message);
  }
}

/** Called once at server startup — registers the global (Codex/Gemini) entries. */
export async function registerHydroclawMcpGlobalServers() {
  await Promise.all([registerForCodex(), registerForGemini()]);
}
