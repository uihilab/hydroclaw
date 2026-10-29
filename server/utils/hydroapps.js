/**
 * HydroApps (Tulane hydroinformatics app catalog) as a catalog channel for
 * method curation. HydroApps runs a read-only MCP server over streamable
 * HTTP; HydroClaw calls it server side, so every agent provider sees the
 * same results. Tools: search_apps, get_app, compare_versions,
 * get_input_contract (the settings a container run may change).
 *
 * Results are cached for ten minutes. Network failures return null rather
 * than failing the caller: the catalog is an extra channel, not a dependency.
 */

const ENDPOINT = process.env.HYDROAPPS_MCP_URL || 'https://hydroinformatics.tulane.edu/lab/hydroappstore/mcp';
const TIMEOUT_MS = 15000;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();
let rpcId = 0;

async function call(tool, args) {
  const key = `${tool}:${JSON.stringify(args)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name: tool, arguments: args } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const raw = await res.text();
  // Streamable HTTP may answer as an SSE stream; take the last data line.
  const body = raw.trim().startsWith('{') ? raw : (raw.match(/^data: (.*)$/gm) || []).pop()?.slice(6) || '';
  const json = JSON.parse(body);
  if (json.error) throw new Error(`HydroApps ${tool}: ${json.error.message || JSON.stringify(json.error)}`);
  const text = json.result?.content?.find((c) => c.type === 'text')?.text ?? '';
  if (json.result?.isError) throw new Error(`HydroApps ${tool}: ${text.slice(0, 300)}`);
  let value;
  try { value = JSON.parse(text); } catch { value = text; }
  cache.set(key, { at: Date.now(), value });
  return value;
}

const quiet = (p) => p.catch(() => null);

/** Listings matching words; type ∈ PWA|WORKFLOW|NOTEBOOK|CONTAINER|EXTERNAL|GRADIS|BUNDLE|DATASET|COLLECTION. */
export const searchApps = (query, { type, tier, limit = 8 } = {}) =>
  quiet(call('search_apps', { query: String(query).slice(0, 200), ...(type ? { type } : {}), ...(tier ? { tier } : {}), limit }));

export const getApp = (slug) => call('get_app', { slug });
export const getInputContract = (slug, version) => call('get_input_contract', { slug, ...(version ? { version } : {}) });
export const compareVersions = (slug, from, to) => call('compare_versions', { slug, from, to });
export const HYDROAPPS_ENDPOINT = ENDPOINT;
