# Configuration reference

HydroClaw reads environment variables from a `.env` file at the repository root. This page lists the variables the code reads, with the defaults the code uses.

## How `.env` is loaded

1. **Server and `npm run dev`.** `server/load-env.js` reads `.env` and sets every key that is not already set. `npm run dev` (`scripts/start-dev.js`) loads it the same way before choosing ports, so `PORT` and `VITE_PORT` in `.env` apply.
2. **Frontend.** Vite reads `.env` itself; only `VITE_`-prefixed variables reach browser code.
3. **Precedence.** A variable set in the shell wins over `.env`.

`cp .env.example .env` gives the defaults below. The [user guide](guide/getting-started.md) walks through a first install.

## Server

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3100` | Express API and WebSocket port. `npm start` serves the built app (`dist/`) here. |
| `VITE_PORT` | `5200` | Vite dev server port (`npm run dev` only). If a port is taken, `npm run dev` uses the next free one. |
| `HOST` | `0.0.0.0` | Address the server binds to. Use `127.0.0.1` to accept connections from this machine only. |
| `WORKSPACES_ROOT` | `~/HydroClaw` | Folder where studies are created and listed. Without the variable, HydroClaw uses the root saved in its project config (`_workspacesRoot`), else `~/HydroClaw`. |
| `DATABASE_PATH` | `~/.hydroclaw/auth.db` | SQLite file holding the local user and settings. Its folder is created when missing. |

## Access and security

| Variable | Default | Description |
|---|---|---|
| `JWT_SECRET` | a public development value | Signs session tokens. Set a long random value before HydroClaw is reachable from other machines: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `API_KEY` | not set | When set, every request must send it in an `X-Api-Key` header. |
| `VITE_IS_PLATFORM` | `false` | Hosted mode: token checks are skipped and the first database user serves every request. Use only behind your own authentication. |

There is no sign-in page. A browser on the same machine as the server gets a 12-hour session for the local user automatically (`POST /api/auth/local-session` accepts only loopback requests from HydroClaw's own page). HydroClaw binds to `127.0.0.1` unless `HOST` is set; it is served only under `localhost`, an IP address, or a name in `HYDROCLAW_ALLOWED_HOSTS`. Requests from other machines need a token from `POST /api/auth/login`, so to use HydroClaw remotely, put it behind your own authentication and TLS (a reverse proxy with sign-in, an SSH tunnel, or a VPN) and set `JWT_SECRET` and `API_KEY`. See [Security](guide/security.md).

## Agents

| Variable | Default | Description |
|---|---|---|
| `CLAUDE_CLI_PATH` | `claude` on `PATH`, else the CLI bundled with the Agent SDK | Claude Code binary. |
| `CURSOR_CLI_PATH` | `cursor-agent`, then `agent` | Cursor CLI command. |
| `GEMINI_BACKEND` | Antigravity when `agy` is installed | `antigravity` or `gemini` forces the CLI the Gemini provider runs. Google retired Gemini CLI for individual accounts in June 2026. |
| `GEMINI_CLI_PATH` | `gemini` | Gemini CLI binary; setting it also selects Gemini CLI over Antigravity. |
| `OPENAI_API_KEY` | not set | Used by Codex when it signs in with an API key instead of a ChatGPT account. |
| `CONTEXT_WINDOW` | `200000` (Claude), `2000000` (Gemini) | Context window shown in the token gauge. `GEMINI_CONTEXT_WINDOW` overrides it for Gemini. |
| `GROQ_API_KEY`, `TOGETHER_API_KEY`, `MISTRAL_API_KEY`, `FIREWORKS_API_KEY` | not set | Enable those API providers (restart the server after setting). |
| `HYDROCLAW_SKIP_MCP_REGISTRATION` | not set | `1` stops the server from registering HydroClaw's MCP server with Codex, Gemini CLI and Antigravity at start. |
| `HYDROCLAW_MCP_TOOLS` | core tools only | `all` registers every HydroClaw tool with the agent directly instead of through `hydro`. |
| `CLAUDE_TOOL_APPROVAL_TIMEOUT_MS` | `55000` | How long a Claude tool approval waits before it is declined. |

Settings → Agents shows each agent CLI's installed and latest version, the command to update, and notices such as a retired CLI.

## Where HydroClaw keeps its own files

`~/.hydroclaw/` holds the study list, model endpoints (`endpoints.json`), skills and graph entries added on this instance (`skills/`, `graph/`), pinned code sources (`sources/`), datasets registered for every study (`datasets.json`), and the database. Each study keeps its own additions in `<study>/.hydroclaw/`.

## Troubleshooting

- A variable has no effect: a variable with the same name set in the shell wins over `.env`.
