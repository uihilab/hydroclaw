/**
 * server/mcp-registration.js
 * ───────────────────────────
 * Registers the HydroClaw MCP server (core/src/mcp_server.ts, exposing the
 * list_hydro_skills / run_hydro_skill / run_hydro_pipeline tools) with each of the three agent backends so it's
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
const TSX_CLI = path.join(__dirname, '..', 'core', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const MCP_SERVER_NAME = 'hydroclaw';

// The current Node binary + core's own tsx, both absolute: `npx tsx` resolved
// tsx from the agent's cwd (a research project without it) and needs a shell
// on Windows, so the server often never started.
function mcpCommand() {
  return { command: process.execPath, args: [TSX_CLI, MCP_SERVER_ENTRYPOINT] };
}

function hydroclawEnv() {
  return {
    HYDROCLAW_SERVER_URL: process.env.HYDROCLAW_SERVER_URL || `http://localhost:${process.env.PORT || 3100}`,
    // No token here: these entries are written into the agents' own config files. The MCP server
    // reads the current agent token from ~/.hydroclaw/agent-token on each call (core/src/HydroClient.ts).
  };
}

/** The HydroClaw MCP server entry, for injecting directly into an agent session's config. */
export function hydroclawMcpServerConfig() {
  return { [MCP_SERVER_NAME]: { type: 'stdio', ...mcpCommand(), env: hydroclawEnv() } };
}

// Claude Code keys ~/.claude.json per-project entries under `projects`, with
// either slash style on Windows.
function claudeProjectEntry(config, projectPath) {
  const projects = config?.projects || {};
  return projects[projectPath] || projects[projectPath.replace(/\\/g, '/')] || projects[projectPath.replace(/\//g, '\\')];
}

/** Register (idempotently) the HydroClaw MCP server for one project, Claude-side. */
export async function registerHydroclawMcpForProject(projectPath) {
  if (!projectPath) return;

  try {
    const claudeConfigPath = path.join(os.homedir(), '.claude.json');
    const raw = await fs.readFile(claudeConfigPath, 'utf8').catch(() => null);
    if (raw) {
      const config = JSON.parse(raw);
      const existing = claudeProjectEntry(config, projectPath)?.mcpServers?.[MCP_SERVER_NAME];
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

// Antigravity CLI (which replaced Gemini CLI) reads its MCP servers from
// ~/.gemini/config/mcp_config.json, in the same mcpServers shape.
async function registerForAntigravity() {
  try {
    const configPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
    let config = {};
    try {
      config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    } catch {
      config = {};
    }
    const { command, args } = mcpCommand();
    const entry = { command, args, env: hydroclawEnv() };
    if (JSON.stringify(config?.mcpServers?.[MCP_SERVER_NAME]) === JSON.stringify(entry)) return;
    config.mcpServers = { ...(config.mcpServers || {}), [MCP_SERVER_NAME]: entry };
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    console.log('[mcp-registration] Registered HydroClaw MCP server for Antigravity CLI');
  } catch (error) {
    console.warn('[mcp-registration] Error registering HydroClaw MCP server for Antigravity:', error.message);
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

    const { command, args } = mcpCommand();
    const entry = { command, args, env: hydroclawEnv() };
    // Rewrite when stale (old npx command, rotated token or port), not only when missing.
    if (JSON.stringify(settings?.mcpServers?.[MCP_SERVER_NAME]) === JSON.stringify(entry)) return;

    settings.mcpServers = {
      ...(settings.mcpServers || {}),
      [MCP_SERVER_NAME]: entry,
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
  await Promise.all([registerForCodex(), registerForGemini(), registerForAntigravity()]);
}
