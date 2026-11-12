/**
 * server/utils/originGuard.js
 * ───────────────────────────
 * Only HydroClaw's own pages may call its API. A web page open in the same
 * browser could otherwise POST to http://localhost:<port>/api/auth/local-session,
 * read the token and drive every endpoint (run plans, commands on a compute
 * node). Two checks:
 *
 *   Host   localhost, an IP address, or a name in HYDROCLAW_ALLOWED_HOSTS
 *          (comma-separated). A DNS-rebinding page reaches the server under
 *          its own domain name, which fails this check.
 *   Origin absent (curl, the MCP server, agents' own HTTP calls), the same
 *          host and port as the request, or a loopback origin on the server
 *          or Vite port (the dev proxy).
 *
 * Webhooks called by outside services are registered before this guard.
 */
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^\[[0-9a-f:.]+\]$/i;

const extraHosts = () => new Set(String(process.env.HYDROCLAW_ALLOWED_HOSTS || '')
  .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));

function splitHost(hostHeader) {
  const h = String(hostHeader || '').trim().toLowerCase();
  const m = h.match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
  return m ? { name: m[1], port: m[2] || '' } : { name: '', port: '' };
}

export function hostAllowed(hostHeader) {
  const { name } = splitHost(hostHeader);
  if (!name) return false;
  return LOOPBACK_NAMES.has(name) || IPV4.test(name) || IPV6.test(name) || extraHosts().has(name);
}

export function originAllowed(origin, hostHeader) {
  if (!origin) return true;
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const defaultPort = u.protocol === 'https:' ? '443' : '80';
  const port = u.port || defaultPort;
  const name = u.hostname.toLowerCase(); // IPv6 keeps its brackets: [::1]
  const host = splitHost(hostHeader);
  if (name === host.name && port === (host.port || defaultPort)) return true;
  const loopback = LOOPBACK_NAMES.has(name);
  const ports = new Set([String(process.env.PORT || 3100), String(process.env.VITE_PORT || 5200)]);
  return loopback && ports.has(port);
}

/** Express middleware: refuse requests from other sites or under unknown host names. */
export function originGuard(req, res, next) {
  if (!hostAllowed(req.headers.host)) {
    return res.status(403).json({ error: `Host ${req.headers.host} is not allowed; add it to HYDROCLAW_ALLOWED_HOSTS to serve HydroClaw under that name` });
  }
  if (!originAllowed(req.headers.origin, req.headers.host)) {
    return res.status(403).json({ error: 'Requests from other sites are not allowed' });
  }
  return next();
}

/** For the WebSocket server's verifyClient. */
export const upgradeAllowed = (req) => hostAllowed(req.headers.host) && originAllowed(req.headers.origin, req.headers.host);
