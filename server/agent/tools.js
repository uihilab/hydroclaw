/**
 * Tools for HydroClaw's own agent loop: the hydroclaw MCP server (the same
 * process Claude, Codex and Gemini get, so every model sees identical tools
 * and provenance) plus three file tools confined to the project folder.
 */
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { hydroclawMcpServerConfig } from '../mcp-registration.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SDK = path.join(__dirname, '..', '..', 'core', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client');
const READ_MAX_CHARS = 6000;
const LIST_MAX_ENTRIES = 200;

let clientPromise = null;
let toolCache = null;

async function mcpClient() {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const { Client } = await import(pathToFileURL(path.join(SDK, 'index.js')).href);
    const { StdioClientTransport } = await import(pathToFileURL(path.join(SDK, 'stdio.js')).href);
    const cfg = hydroclawMcpServerConfig().hydroclaw;
    const transport = new StdioClientTransport({ command: cfg.command, args: cfg.args, env: { ...process.env, ...cfg.env }, stderr: 'ignore' });
    const client = new Client({ name: 'hydroclaw-agent-loop', version: '1.0.0' });
    transport.onclose = () => { clientPromise = null; toolCache = null; };
    await client.connect(transport);
    return client;
  })();
  clientPromise.catch(() => { clientPromise = null; });
  return clientPromise;
}

const FILE_TOOLS = [
  {
    name: 'list_files',
    description: 'List files and folders under a project folder.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Folder relative to the project (default ".")' } } },
  },
  {
    name: 'read_file',
    description: `Read a text file in the project (up to ${READ_MAX_CHARS} characters from offset).`,
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' } }, required: ['path'] },
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a text file in the project.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
];

// Opt-in only (e.g. a baseline where the model writes its own analysis code).
const EXTRA_TOOLS = [
  {
    name: 'run_python',
    description: "Run a Python script in HydroClaw's private environment (numpy, pandas, scipy, xarray available; the working directory is the project). Print what you need; stdout comes back.",
    inputSchema: { type: 'object', properties: { script: { type: 'string' }, packages: { type: 'array', description: 'extra pip packages' } }, required: ['script'] },
  },
];

/**
 * Tools offered to the model. allow: optional list of names; when given, only
 * those (MCP, file and extra tools alike) are offered.
 */
export async function listTools(allow = null) {
  if (!toolCache) {
    const client = await mcpClient();
    const { tools } = await client.listTools();
    toolCache = tools;
  }
  const all = [...toolCache, ...FILE_TOOLS, ...(allow ? EXTRA_TOOLS : [])];
  return allow ? all.filter((t) => allow.includes(t.name)) : all;
}

/** One line per tool: name(arg: type, optional?: type) — first sentence of the description. */
export function toolCatalog(tools) {
  return tools.map((t) => {
    const props = t.inputSchema?.properties || {};
    const req = new Set(t.inputSchema?.required || []);
    const args = Object.entries(props)
      .filter(([k]) => k !== 'project_path')
      .map(([k, v]) => `${k}${req.has(k) ? '' : '?'}: ${v.type || (v.anyOf ? 'any' : 'object')}`)
      .join(', ');
    const desc = String(t.description || '').split(/(?<=\.)\s/)[0];
    return `- ${t.name}(${args}) — ${desc}`;
  }).join('\n');
}

function insideProject(projectPath, rel) {
  const root = path.resolve(projectPath);
  const target = path.resolve(root, String(rel || '.'));
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`${rel} is outside the project`);
  return target;
}

// write_file is for notes, plans and scripts. Data files come from fetch steps and results
// from run steps, which record where they came from; a model must not type a table of
// values into the project (a 27B model fabricated whole datasets, 2026-11-05).
const DATA_EXT = /\.(csv|tsv|txt|dat|nc|nc4|cdf|h5|hdf5?|zarr|grib2?|tif|tiff|asc|parquet|feather|xlsx?|json|geojson|gpkg|shp|dbf|rds|rdata|npy|npz|pkl|pickle)$/i;
const RESULT_DIRS = /^(Data|Analysis[\\/]outputs|\.hydroclaw)([\\/]|$)/i;
export function dataWriteRefusal(projectPath, file) {
  const rel = path.relative(path.resolve(projectPath), file);
  if (RESULT_DIRS.test(rel)) return `write_file cannot write under ${rel.split(/[\\/]/)[0]}/: data come from fetch steps and results from run steps (plan_study, run_hydro_skill, run_method), which record their provenance.`;
  if (DATA_EXT.test(rel)) return `write_file writes notes (.md) and scripts, not data files (${path.extname(rel)}). Fetch data with plan_study or the fetch tools; results are written by the step that computes them. If the data cannot be fetched, report that instead.`;
  return null;
}

async function runFileTool(name, args, projectPath) {
  if (name === 'list_files') {
    const dir = insideProject(projectPath, args.path);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const lines = entries.filter((e) => !['node_modules', '.git'].includes(e.name)).slice(0, LIST_MAX_ENTRIES)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return lines.join('\n') || '(empty)';
  }
  if (name === 'read_file') {
    const file = insideProject(projectPath, args.path);
    const text = await fs.readFile(file, 'utf8');
    const offset = Math.max(0, Number(args.offset) || 0);
    const chunk = text.slice(offset, offset + READ_MAX_CHARS);
    const more = offset + READ_MAX_CHARS < text.length ? `\n[… ${text.length - offset - READ_MAX_CHARS} more characters; read again with offset ${offset + READ_MAX_CHARS}]` : '';
    return chunk + more;
  }
  if (name === 'write_file') {
    const file = insideProject(projectPath, args.path);
    const refused = dataWriteRefusal(projectPath, file);
    if (refused) throw new Error(refused);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, String(args.content ?? ''), 'utf8');
    return `Wrote ${path.relative(projectPath, file)} (${String(args.content ?? '').length} characters)`;
  }
  throw new Error(`Unknown tool ${name}`);
}

/** Run a tool; returns {text, isError}. project_path is filled in when the tool takes it. */
export async function callTool(name, args, projectPath) {
  try {
    if (FILE_TOOLS.some((t) => t.name === name)) {
      return { text: await runFileTool(name, args || {}, projectPath), isError: false };
    }
    if (name === 'run_python') {
      const client = await mcpClient();
      const direct = toolCache?.some((t) => t.name === 'run_method');
      const runArgs = { project_path: projectPath, runtime: 'python', script: String(args?.script || ''), ...(args?.packages ? { packages: args.packages } : {}) };
      const res = await client.callTool(direct ? { name: 'run_method', arguments: runArgs } : { name: 'hydro', arguments: { tool: 'run_method', args: runArgs } });
      return { text: (res.content || []).map((c) => (c.type === 'text' ? c.text : '')).join('\n'), isError: Boolean(res.isError) };
    }
    const tools = await listTools();
    const tool = tools.find((t) => t.name === name);
    if (!tool) return { text: `Unknown tool "${name}". Use one of: ${tools.map((t) => t.name).join(', ')}`, isError: true };
    // The agent works in this session's study only: project_path is always the session's,
    // whatever the model wrote ("." would mean HydroClaw's own folder). Advanced tools go
    // through `hydro` {tool, args}; tools without a project_path argument ignore it.
    const input = { ...(args || {}) };
    if (tool.inputSchema?.properties?.project_path) input.project_path = projectPath;
    if (name === 'hydro' && input.args && typeof input.args === 'object') input.args = { ...input.args, project_path: projectPath };
    const client = await mcpClient();
    const res = await client.callTool({ name, arguments: input });
    const text = (res.content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
    return { text, isError: Boolean(res.isError) };
  } catch (e) {
    return { text: `Tool ${name} failed: ${e.message}`, isError: true };
  }
}
