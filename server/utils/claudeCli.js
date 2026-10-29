/**
 * Locate the Claude Code CLI used for login and terminal sessions.
 *
 * Order: CLAUDE_CLI_PATH, `claude` on PATH, then the CLI bundled with
 * @anthropic-ai/claude-agent-sdk (the same one HydroClaw's chat runs through,
 * so a login made with it is the login chat uses). Returns null if none exist.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_CLI = path.resolve(__dirname, '..', '..', 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'cli.js');
const CACHE_MS = 30_000;
let cached = null;

function onPath() {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    });
    return out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || null;
  } catch {
    return null;
  }
}

export function resolveClaudeCli() {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.cli;
  let cli = null;
  const custom = process.env.CLAUDE_CLI_PATH;
  if (custom && fs.existsSync(custom)) cli = { bin: custom, args: [], source: 'env' };
  else {
    const found = onPath();
    if (found) cli = { bin: 'claude', args: [], source: 'path' };
    else if (fs.existsSync(BUNDLED_CLI)) cli = { bin: process.execPath, args: [BUNDLED_CLI], source: 'bundled' };
  }
  cached = { cli, at: Date.now() };
  return cli;
}

/** Shell text that invokes the CLI (PowerShell on Windows, bash elsewhere). */
export function claudeShellInvocation() {
  const cli = resolveClaudeCli();
  if (!cli || cli.source === 'path') return 'claude';
  const parts = [cli.bin, ...cli.args].map((p) => `"${p}"`);
  return process.platform === 'win32' ? `& ${parts.join(' ')}` : parts.join(' ');
}

/** Replace a leading `claude` in a command line with the resolved invocation. */
export function withClaudeCli(command) {
  if (!command || !/^claude(\s|$)/.test(command)) return command;
  return command.replace(/^claude/, claudeShellInvocation());
}
