/**
 * The agent CLIs HydroClaw drives: what each needs, what replaced what, and a
 * check of installed against published versions (GET /api/cli/health, shown
 * in Settings → Agents). Kept here so a retired or renamed CLI is one edit.
 */
import { execFile } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { resolveClaudeCli } from './claudeCli.js';

const isWin = process.platform === 'win32';

export const AGENT_CLIS = [
  {
    id: 'claude', name: 'Claude Code', command: 'claude', npm: '@anthropic-ai/claude-code',
    install: 'npm install -g @anthropic-ai/claude-code',
    // HydroClaw falls back to the CLI bundled with the Agent SDK in its own node_modules.
    bundled: { npm: '@anthropic-ai/claude-agent-sdk', update: 'npm install @anthropic-ai/claude-agent-sdk@latest (in the HydroClaw folder)' },
  },
  {
    id: 'codex', name: 'Codex', command: 'codex', npm: '@openai/codex',
    install: 'npm install -g @openai/codex',
  },
  {
    // The Gemini provider runs Antigravity CLI when it is installed, else Gemini CLI.
    id: 'gemini', name: 'Antigravity CLI', command: 'agy', resolve: () => agyCommand(),
    install: isWin ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    docs: 'https://antigravity.google/docs/install?tab=cli',
    replaces: {
      name: 'Gemini CLI', command: 'gemini', npm: '@google/gemini-cli',
      notice: 'Google retired Gemini CLI for individual accounts (free, AI Pro and AI Ultra) on June 18, 2026; it still works with paid Gemini API keys and enterprise licences. Install Antigravity CLI (agy), run it once to sign in, and HydroClaw uses it for the Gemini provider.',
    },
  },
  {
    id: 'cursor', name: 'Cursor CLI', command: 'cursor-agent',
    install: 'curl https://cursor.com/install -fsS | bash',
  },
];

const CACHE_MS = 12 * 60 * 60 * 1000;
let cached = null;

function run(command, args, timeout = 8000) {
  return new Promise((resolve) => {
    // A bare name needs the shell on Windows (npm installs .cmd shims); a full path must not use it.
    execFile(command, args, { timeout, shell: isWin && !path.isAbsolute(command), windowsHide: true }, (err, stdout, stderr) => {
      resolve(err ? null : `${stdout}${stderr}`.trim());
    });
  });
}

const versionOf = (text) => text?.match(/\d+\.\d+\.\d+(?:[-.][\w.]+)?/)?.[0] || null;

async function latestOnNpm(pkg) {
  try {
    const r = await fetch(`https://registry.npmjs.org/${pkg}/latest`, { signal: AbortSignal.timeout(6000) });
    return r.ok ? (await r.json()).version || null : null;
  } catch {
    return null;
  }
}

const newer = (a, b) => {
  const p = (v) => v.split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/**
 * The agy binary. Its installer puts it in %LOCALAPPDATA%/agy/bin and adds that
 * folder to the user PATH, which a server started before the install does not
 * see; the installed binary is used directly when it is there.
 */
export function agyCommand() {
  const installed = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : null;
  return installed && existsSync(installed) ? installed : 'agy';
}

/** Which CLI the Gemini provider runs: Antigravity when installed (or GEMINI_BACKEND=antigravity). */
export async function geminiBackend() {
  if (process.env.GEMINI_CLI_PATH) return 'gemini';
  if (process.env.GEMINI_BACKEND === 'antigravity' || process.env.GEMINI_BACKEND === 'gemini') {
    return process.env.GEMINI_BACKEND === 'antigravity' ? 'agy' : 'gemini';
  }
  return (await run(agyCommand(), ['--version'], 5000)) ? 'agy' : 'gemini';
}

/** Antigravity keeps its sign-in in the OS keyring; its settings folder appears after the first run. */
export const antigravitySetUp = () => existsSync(path.join(os.homedir(), '.gemini', 'antigravity-cli'));

async function check(cli) {
  let installed = versionOf(await run(cli.resolve?.() || cli.command, ['--version']));
  let npm = cli.npm;
  let update = `npm install -g ${cli.npm}@latest`;
  let compare = installed;
  let via = null;
  if (!installed && cli.bundled) {
    const c = resolveClaudeCli();
    if (c && c.source !== 'path') {
      installed = versionOf(await run(c.bin, [...c.args, '--version']));
      // The SDK has its own version numbers; compare those, not the CLI's.
      try {
        compare = JSON.parse(readFileSync(path.join(path.dirname(c.args[0] || ''), 'package.json'), 'utf8')).version;
      } catch {
        compare = null;
      }
      via = compare ? `Agent SDK ${compare}` : 'Agent SDK';
      ({ npm, update } = cli.bundled);
    }
  }
  const row = { id: cli.id, name: cli.name, command: cli.command, installed: !!installed, version: installed, via, install: cli.install, docs: cli.docs || null, notices: [] };
  if (npm && compare) {
    row.latest = await latestOnNpm(npm);
    row.updateAvailable = !!(row.latest && newer(row.latest, compare));
    if (row.updateAvailable) row.update = update;
  }
  if (cli.replaces) {
    const old = versionOf(await run(cli.replaces.command, ['--version']));
    row.replaces = { name: cli.replaces.name, command: cli.replaces.command, installed: !!old, version: old };
    if (!installed) row.notices.push(cli.replaces.notice);
    else if (!antigravitySetUp()) row.notices.push('Run agy once in a terminal to sign in; HydroClaw runs it headless with the saved session.');
    row.active = installed ? cli.command : old ? cli.replaces.command : null;
  }
  return row;
}

/** Installed and published versions of every agent CLI, cached for 12 hours. */
export async function agentCliHealth({ refresh = false } = {}) {
  if (!refresh && cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value = { checkedAt: new Date().toISOString(), clis: await Promise.all(AGENT_CLIS.map(check)) };
  cached = { at: Date.now(), value };
  return value;
}
