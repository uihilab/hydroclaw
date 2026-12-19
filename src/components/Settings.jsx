import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { authenticatedFetch, api } from '../utils/api';
import { writeCliAvailability } from '../utils/cliAvailability';
import GitSettings from './GitSettings';
import LoginModal from './LoginModal';
import AccountContent from './settings/AccountContent';
import MessagingContent from './settings/MessagingContent';
import PermissionsContent from './settings/PermissionsContent';
import McpServersContent from './settings/McpServersContent';
import ComputePanel from './ComputePanel';

// HydroClaw settings: which model runs the agent, where studies live, what
// this machine can compute, and the identity used for study versions.

const SECTIONS = [
  { id: 'agent', label: 'Agent', note: 'Which model plans and explains' },
  { id: 'studies', label: 'Studies', note: 'Folder, theme and language' },
  { id: 'environment', label: 'Environment', note: 'What this machine can run' },
  { id: 'compute', label: 'Compute', note: 'SSH machines and Slurm clusters' },
  { id: 'messaging', label: 'Messaging', note: 'Discord, Telegram, Slack, WhatsApp' },
  { id: 'versions', label: 'Versions', note: 'Identity for study history' },
];
// Older callers still pass the tab names of the original interface.
const LEGACY_TAB = { agents: 'agent', appearance: 'studies', git: 'versions' };

const PROVIDERS = [
  { group: 'Signed-in assistants', items: [
    { id: 'claude', name: 'Claude Code', cli: true },
    { id: 'codex', name: 'Codex', cli: true },
    { id: 'gemini', name: 'Antigravity (Gemini)', cli: true },
  ] },
  { group: 'Your endpoint or key', items: [{ id: 'openai', name: 'OpenAI (API key)' }, { id: 'openai-compatible', name: 'Custom endpoint' }] },
  { group: 'On this machine', items: [{ id: 'ollama', name: 'Ollama' }, { id: 'lmstudio', name: 'LM Studio' }] },
  { group: 'API key in .env', items: [
    { id: 'groq', name: 'Groq' }, { id: 'together', name: 'Together AI' },
    { id: 'mistral', name: 'Mistral' }, { id: 'fireworks', name: 'Fireworks' },
  ] },
];
const CLI_IDS = ['claude', 'codex', 'gemini'];
// Providers a conversation can run on (and so can be the default).
const CHAT_IDS = ['claude', 'codex', 'gemini', 'openai-compatible', 'ollama', 'lmstudio', 'groq', 'together', 'mistral', 'fireworks'];
const nameOf = (id) => PROVIDERS.flatMap((g) => g.items).find((p) => p.id === id)?.name || id;

const readJson = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify({ ...value, lastUpdated: new Date().toISOString() })); } catch {}
};

function statusText(s) {
  if (!s) return '…';
  if (s.cliAvailable === false) return 'not installed';
  if (s.authenticated) return s.email || 'signed in';
  if (s.available) return s.models?.length ? `${s.models.length} models` : 'available';
  if (s.available === false) return 'not set up';
  return 'not signed in';
}
const isReady = (s) => !!(s && (s.authenticated || s.available));

function Heading({ children, note }) {
  return (
    <div className="mb-3 border-b border-border pb-2">
      <h3 className="hc-caps text-[13px] font-semibold text-foreground">{children}</h3>
      {note && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{note}</p>}
    </div>
  );
}

function Btn({ children, primary, ...props }) {
  return (
    <button {...props}
      className={`hc-caps border px-3 py-1.5 text-[12px] disabled:opacity-50 ${primary ? 'border-primary bg-primary text-primary-foreground hover:opacity-90' : 'border-border text-foreground hover:bg-muted'}`}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Agent

function McpPanel({ agent }) {
  const [servers, setServers] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [testResults, setTestResults] = useState({});
  const [serverTools, setServerTools] = useState({});
  const [toolsLoading, setToolsLoading] = useState({});
  const base = agent === 'codex' ? '/api/codex/mcp' : '/api/mcp';

  const load = useCallback(async () => {
    try {
      const res = await authenticatedFetch(`${base}/config/read`);
      const data = res.ok ? await res.json() : null;
      if (data?.success && data.servers) { setServers(data.servers); return; }
      const cli = await authenticatedFetch(`${base}/cli/list`);
      const list = cli.ok ? await cli.json() : null;
      setServers((list?.servers || []).map((s) => ({
        id: s.name, name: s.name, type: s.type || 'stdio', scope: 'user',
        config: { command: s.command || '', args: s.args || [], url: s.url || '', env: s.env || {} },
      })));
    } catch (err) { setError(err.message); }
  }, [base]);
  useEffect(() => { load(); }, [load]);

  const remove = async (id, scope = 'user') => {
    if (!confirm(`Remove the MCP server "${id}"?`)) return;
    const url = agent === 'codex' ? `${base}/cli/remove/${id}` : `${base}/cli/remove/${id}?scope=${scope}`;
    const res = await authenticatedFetch(url, { method: 'DELETE' });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || 'Could not remove the server');
    load();
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (form.editing) await authenticatedFetch(`${base}/cli/remove/${form.editing}${agent === 'codex' ? '' : '?scope=user'}`, { method: 'DELETE' });
      const args = form.args.trim() ? form.args.trim().split(/\s+/) : [];
      const body = agent === 'codex'
        ? { name: form.name, command: form.command, args, env: {} }
        : { name: form.name, type: form.type, scope: 'user', command: form.command, args, url: form.url, headers: {}, env: {} };
      const res = await authenticatedFetch(`${base}/cli/add`, { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not add the server');
      setForm(null); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const test = async (id, scope = 'user') => {
    const res = await authenticatedFetch(`/api/mcp/servers/${id}/test?scope=${scope}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setTestResults((r) => ({ ...r, [id]: data.testResult || { success: false, message: data.error } }));
  };
  const discover = async (id, scope = 'user') => {
    setToolsLoading((l) => ({ ...l, [id]: true }));
    const res = await authenticatedFetch(`/api/mcp/servers/${id}/tools?scope=${scope}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setServerTools((t) => ({ ...t, [id]: data.toolsResult }));
    setToolsLoading((l) => ({ ...l, [id]: false }));
  };
  const edit = (s) => setForm({
    editing: s.name, name: s.name, type: s.type || 'stdio', command: s.config?.command || '',
    args: (s.config?.args || []).join(' '), url: s.config?.url || '',
  });

  const field = 'w-full border border-border bg-background px-2 py-1.5 text-[13px]';
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-muted-foreground">
        HydroClaw registers its own <code className="font-mono">hydroclaw</code> server in each study. Add other MCP servers here
        (another lab service, a model environment) to make their tools available to {agent === 'codex' ? 'Codex' : 'Claude Code'} in every study.
      </p>
      {form ? (
        <form onSubmit={save} className="space-y-2 border border-border p-3 text-[13px]">
          <div className="grid grid-cols-[7rem_1fr] items-center gap-2">
            <label>Name</label>
            <input className={field} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {agent !== 'codex' && (<>
              <label>Transport</label>
              <select className={field} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="stdio">stdio (a local command)</option>
                <option value="http">http (a URL)</option>
                <option value="sse">sse (a URL)</option>
              </select>
            </>)}
            {form.type === 'stdio' || agent === 'codex' ? (<>
              <label>Command</label>
              <input className={field} required placeholder="npx" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
              <label>Arguments</label>
              <input className={field} placeholder="-y some-mcp-server" value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} />
            </>) : (<>
              <label>URL</label>
              <input className={field} required placeholder="https://…/mcp" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            </>)}
          </div>
          <div className="flex gap-2 pt-1">
            <Btn primary type="submit" disabled={busy}>{busy ? 'Saving…' : form.editing ? 'Save' : 'Add server'}</Btn>
            <Btn type="button" onClick={() => setForm(null)}>Cancel</Btn>
          </div>
        </form>
      ) : null}
      {error && <p className="text-[12.5px] text-destructive">{error}</p>}
      <div className="hc-flat">
        <McpServersContent
          agent={agent}
          servers={servers}
          onAdd={() => setForm({ name: '', type: 'stdio', command: '', args: '', url: '' })}
          onEdit={edit}
          onDelete={remove}
          onTest={test}
          onDiscoverTools={discover}
          testResults={testResults}
          serverTools={serverTools}
          toolsLoading={toolsLoading}
        />
      </div>
    </div>
  );
}

function PermissionsPanel({ agent }) {
  const key = { claude: 'claude-settings', codex: 'codex-settings', gemini: 'gemini-settings' }[agent];
  const [s, setS] = useState(() => readJson(key, {}));
  const [newAllowed, setNewAllowed] = useState('');
  const [newDisallowed, setNewDisallowed] = useState('');
  const update = (patch) => setS((prev) => {
    const next = { ...prev, ...patch };
    writeJson(key, next);
    return next;
  });
  const set = (k) => (v) => update({ [k]: typeof v === 'function' ? v(s[k] ?? []) : v });
  return (
    <div className="hc-flat">
      <PermissionsContent
        agent={agent}
        skipPermissions={!!s.skipPermissions}
        setSkipPermissions={set('skipPermissions')}
        permissionMode={s.permissionMode || 'default'}
        setPermissionMode={set('permissionMode')}
        allowedTools={s.allowedTools || []}
        setAllowedTools={set('allowedTools')}
        disallowedTools={s.disallowedTools || []}
        setDisallowedTools={set('disallowedTools')}
        newAllowedTool={newAllowed}
        setNewAllowedTool={setNewAllowed}
        newDisallowedTool={newDisallowed}
        setNewDisallowedTool={setNewDisallowed}
      />
      <p className="mt-3 text-[12px] text-muted-foreground">Saved as you change them; used from the next agent message.</p>
    </div>
  );
}

function AgentSection({ projects }) {
  const [selected, setSelected] = useState('claude');
  const [view, setView] = useState('account');
  const [status, setStatus] = useState({});
  const [login, setLogin] = useState(null);
  // The preferred provider and each study's own provider (server/utils/agent-prefs.js).
  const [prefs, setPrefs] = useState(null);
  const loadPrefs = useCallback(() => authenticatedFetch('/api/agent/preferences').then((r) => r.json()).then(setPrefs).catch(() => {}), []);
  useEffect(() => { loadPrefs(); }, [loadPrefs]);
  const savePrefs = async (body) => {
    const res = await authenticatedFetch('/api/agent/preferences', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) await loadPrefs();
    // Open studies pick up the change for their next conversation.
    window.dispatchEvent(new CustomEvent('hydroclaw:agent-preferences'));
  };
  const defaultId = prefs?.provider;
  // Only studies that still exist; a deleted study's choice is not a setting anyone can act on.
  const ownChoice = Object.entries(prefs?.projects || {}).filter(([name]) => !projects || projects.some((p) => p.name === name));
  const studyName = (name) => projects?.find((p) => p.name === name)?.displayName || name;

  const check = useCallback(async (id) => {
    try {
      const res = await authenticatedFetch(`/api/cli/${id}/status`);
      const data = await res.json();
      setStatus((s) => ({ ...s, [id]: data }));
      if (CLI_IDS.includes(id)) {
        writeCliAvailability(id, { cliAvailable: data.cliAvailable !== false, cliCommand: data.cliCommand || id, installHint: data.installHint || null });
      }
    } catch (err) {
      setStatus((s) => ({ ...s, [id]: { error: err.message } }));
    }
  }, []);
  useEffect(() => {
    PROVIDERS.flatMap((g) => g.items).filter((p) => !['openai-compatible', 'openai'].includes(p.id)).forEach((p) => check(p.id));
    authenticatedFetch('/api/agent/endpoints').then((r) => r.json()).then((d) => {
      const active = (d.endpoints || []).find((e) => e.id === d.active);
      const openai = (d.endpoints || []).find((e) => e.id === 'openai');
      setStatus((s) => ({ ...s,
        'openai-compatible': active ? { available: true, label: active.label } : { available: false },
        openai: openai ? { available: true, label: openai.model } : { available: false } }));
    }).catch(() => {});
  }, [check]);

  const cli = CLI_IDS.includes(selected);
  const st = status[selected];
  const provider = PROVIDERS.flatMap((g) => g.items).find((p) => p.id === selected);
  const openLogin = () => setLogin(selected);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 md:flex-row">
      <nav className="w-full shrink-0 md:w-56">
        {PROVIDERS.map((g) => (
          <div key={g.group} className="mb-4">
            <div className="hc-caps mb-1 text-[11px] text-muted-foreground/80">{g.group}</div>
            {g.items.map((p) => {
              const s = status[p.id];
              return (
                <button key={p.id} onClick={() => { setSelected(p.id); setView('account'); }}
                  className={`flex w-full items-baseline justify-between gap-2 border-l-2 py-1 pl-2.5 pr-1 text-left text-[13px] ${selected === p.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                  <span className={selected === p.id ? 'font-semibold' : ''}>{p.name}
                    {defaultId === p.id && <span className="hc-caps ml-1.5 text-[10px] font-semibold text-primary">default</span>}
                  </span>
                  <span className={`truncate text-[11px] ${isReady(s) ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground/70'}`}>
                    {['openai-compatible', 'openai'].includes(p.id) && s?.label ? s.label : statusText(s)}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="min-h-0 min-w-0 flex-1">
        <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-border pb-2">
          <h3 className="hc-caps text-[15px] font-semibold text-foreground">{provider?.name}</h3>
          {cli && (
            <div className="hc-caps flex gap-4 text-[12px]">
              {[['account', 'Account'], ['permissions', 'Permissions'], ...(selected !== 'gemini' ? [['mcp', 'MCP servers']] : [])].map(([id, label]) => (
                <button key={id} onClick={() => setView(id)} aria-current={view === id ? 'page' : undefined} className="hc-link">{label}</button>
              ))}
            </div>
          )}
        </div>
        {(!cli || view === 'account') && CHAT_IDS.includes(selected) && prefs && (
          <div className="mb-4 border border-border px-3 py-2.5 text-[12.5px]">
            {defaultId === selected ? (
              <p>
                New conversations use {provider?.name}
                {prefs.source === 'signed-in' ? ', the first signed-in assistant, until you choose a default.' : ' by default.'}
                {' '}A study keeps the provider you last picked when starting a conversation in it.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1">New conversations use {nameOf(defaultId)}{prefs.preferred ? '' : ', the first signed-in assistant'}, unless a study has its own provider.</p>
                <Btn primary onClick={() => savePrefs({ preferred: selected })} disabled={!isReady(st)}
                  title={isReady(st) ? undefined : 'Sign in or set it up first'}>Use {provider?.name} by default</Btn>
              </div>
            )}
            {ownChoice.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-border pt-2">
                {ownChoice.map(([name, id]) => (
                  <li key={name} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate">{studyName(name)} uses {nameOf(id)}</span>
                    <button className="hc-link shrink-0 text-[12px]" onClick={() => savePrefs({ project: name, provider: null })}>Use the default</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {(!cli || view === 'account') && (
          <div className="hc-flat">
            <AccountContent agent={selected} authStatus={st ? { ...st, loading: false } : { loading: true }} onLogin={openLogin} />
          </div>
        )}
        {cli && view === 'permissions' && <PermissionsPanel key={selected} agent={selected} />}
        {cli && view === 'mcp' && <McpPanel key={selected} agent={selected} />}
      </div>

      <LoginModal
        key={login || 'none'}
        isOpen={!!login}
        onClose={() => setLogin(null)}
        provider={login || ''}
        project={projects?.[0] || { name: 'default', fullPath: '' }}
        onComplete={(code) => { if (code === 0 && login) check(login); }}
        isAuthenticated={!!status[login]?.authenticated}
        cliAvailable={status[login]?.cliAvailable !== false}
        installHint={status[login]?.installHint || null}
      />
    </div>
  );
}

// -------------------------------------------------------------- Studies

function StudiesSection() {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const [root, setRoot] = useState('');
  const [defaultRoot, setDefaultRoot] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.getWorkspaceRoot().then((r) => r.json()).then((d) => {
      setRoot(d.path || ''); setDefaultRoot(d.defaultPath || '');
    }).catch(() => {});
  }, []);
  const save = async (value) => {
    setMessage('');
    const res = await api.setWorkspaceRoot(value || null);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage(data.error || 'Could not save the folder'); return; }
    setRoot(data.path || value || defaultRoot);
    setMessage('Saved. New studies are created here.');
  };

  return (
    <div className="max-w-2xl space-y-8">
      <section>
        <Heading note="Each study is a folder here, holding its data, run records and manuscript. Existing studies stay where they are.">Studies folder</Heading>
        <div className="flex gap-2">
          <input className="min-w-0 flex-1 border border-border bg-background px-2 py-1.5 font-mono text-[12.5px]"
            value={root} placeholder={defaultRoot} onChange={(e) => setRoot(e.target.value)} />
          <Btn primary onClick={() => save(root.trim())}>Save</Btn>
          <Btn onClick={() => { setRoot(defaultRoot); save(''); }}>Default</Btn>
        </div>
        <p className="mt-1.5 text-[12px] text-muted-foreground">Default: <span className="font-mono">{defaultRoot}</span>. Deleted studies are moved to its <span className="font-mono">.deleted</span> folder.</p>
        {message && <p className="mt-1 text-[12.5px] text-foreground">{message}</p>}
      </section>

      <section>
        <Heading>Theme</Heading>
        <div className="flex gap-2">
          <Btn primary={!isDarkMode} onClick={() => isDarkMode && toggleDarkMode()}>Light</Btn>
          <Btn primary={isDarkMode} onClick={() => !isDarkMode && toggleDarkMode()}>Dark</Btn>
        </div>
      </section>

    </div>
  );
}

// ---------------------------------------------------------- Environment

const CREDENTIALS = {
  copernicus_cds: ['Copernicus CDS (ERA5)', '~/.cdsapirc'],
  nasa_earthdata: ['NASA Earthdata (NLDAS, GPM, SMAP)', '~/.netrc entry for urs.earthdata.nasa.gov'],
  noaa_cdo: ['NOAA Climate Data Online', 'NOAA_CDO_TOKEN in .env'],
};

// Context compression: Headroom's local proxy compresses what Claude and Codex send to their models.
function HeadroomSection() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await authenticatedFetch('/api/hydro-plan/headroom');
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not read Headroom');
      setD(j); setError('');
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const toggle = async (enabled) => {
    const r = await authenticatedFetch('/api/hydro-plan/headroom', { method: 'PUT', body: JSON.stringify({ enabled }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setError(j.error || 'Could not save'); else { setD(j); setError(''); }
  };
  const note = 'Headroom (Apache-2.0) runs on this machine and compresses what the agents send to their models: tool results, tables, logs and code, with the originals kept retrievable. Its telemetry is off.';
  if (!d) return <section><Heading note={note}>Context compression</Heading><p className="text-muted-foreground">{error || 'Checking Headroom…'}</p></section>;
  const s = d.savings;
  return (
    <section>
      <Heading note={note}>Context compression</Heading>
      <table className="w-full"><tbody>
        <tr className="border-b border-border/60">
          <td className="py-1.5 pr-4 font-medium text-foreground">Headroom</td>
          <td className={`py-1.5 pr-4 ${d.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
            {!d.installed ? <>not installed; set up with: <code>{d.setup}</code></> : !d.enabled ? 'off' : d.running ? `running on port ${d.port}` : 'starts with the first agent message'}
          </td>
          <td className="py-1.5 text-right">
            {d.installed && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input type="checkbox" className="accent-primary" checked={!!d.enabled} onChange={(e) => toggle(e.target.checked)} />
                Compress agent context
              </label>
            )}
          </td>
        </tr>
        {s && (
          <tr className="border-b border-border/60">
            <td className="py-1.5 pr-4 font-medium text-foreground">Saved so far</td>
            <td className="py-1.5 text-muted-foreground" colSpan={2}>
              {s.tokensSaved.toLocaleString()} tokens across {s.requests.toLocaleString()} requests, all studies (each study's share is on its Study page)
            </td>
          </tr>
        )}
      </tbody></table>
      <p className="mt-2 text-muted-foreground">Claude, Codex, Gemini CLI and the OpenAI-compatible providers (Ollama, LM Studio, Groq, Together, Mistral, Fireworks) go through it, and Antigravity with a Gemini API key; Antigravity signed in with Google connects directly, because Headroom sends that traffic to a Google test endpoint. HydroClaw's own tool results are compressed before any agent reads them, Antigravity included.</p>
      {(error || d.error) && <p className="mt-2 text-destructive">{error || d.error}</p>}
    </section>
  );
}

const ENGINE_LABEL = { auto: 'Automatic', docker: 'Docker', podman: 'Podman', apptainer: 'Apptainer', singularity: 'Singularity' };
const ENGINE_INSTALL = [
  ['Docker Desktop', 'Windows and macOS', 'https://docs.docker.com/desktop/'],
  ['Docker Engine', 'Linux', 'https://docs.docker.com/engine/install/'],
  ['Podman', 'Linux, no root daemon', 'https://podman.io/docs/installation'],
  ['Apptainer', 'HPC clusters; often already a module (module load apptainer)', 'https://apptainer.org/docs/admin/main/installation.html'],
];

// Opens a page of the user guide (docs/guide/<page>.md) in the Docs view.
function openGuide(page) {
  window.__hcGuidePage = page;
  window.dispatchEvent(new CustomEvent('hydroclaw:open-guide', { detail: { page } }));
}

const elapsed = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

function ContainersSection({ refreshKey }) {
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState({});
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await authenticatedFetch('/api/hydro-plan/containers');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not read the container engines');
      setData(d); setJobs(d.jobs || {}); setError('');
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  // While a fetch runs, poll its progress; reload the list when the last one ends.
  const running = Object.values(jobs).some((j) => j.state === 'running');
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(async () => {
      try {
        const d = await (await authenticatedFetch('/api/hydro-plan/containers/jobs')).json();
        setJobs(d);
        if (!Object.values(d).some((j) => j.state === 'running')) load();
      } catch {}
    }, 2000);
    return () => clearInterval(t);
  }, [running, load]);

  const call = async (url, body, method = 'POST') => {
    const r = await authenticatedFetch(url, { method, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setError(d.error || `Request failed (${r.status})`); return null; }
    setError('');
    return d;
  };
  const saveSettings = async (patch) => { if (await call('/api/hydro-plan/containers/settings', { ...data.settings, ...patch }, 'PUT')) load(); };
  const fetchNow = async (img) => {
    const d = await call('/api/hydro-plan/containers/stage', { image: img.image });
    if (d?.job) setJobs((j) => ({ ...j, [img.image]: { ...d.job, now: Date.now() } }));
  };
  const remove = async (img) => {
    const size = img.localSize || (img.sizeGB != null ? `about ${img.sizeGB} GB` : 'size unknown');
    if (!confirm(`Remove ${img.name} (${size}) from this machine? A step that needs it fetches it again.`)) return;
    if (await call('/api/hydro-plan/containers/remove', { image: img.image })) load();
  };

  const note = 'A few models are published as images. They run with only the step folder mounted, fetched on first use or ahead of time here.';
  if (!data) return <section><Heading note={note}>Containers</Heading><p className="text-muted-foreground">{error || 'Checking container engines…'}</p></section>;
  const { settings, engines, engine, images } = data;
  const chosen = engines.find((e) => e.name === settings.engine);
  return (
    <section>
      <Heading note={note}>Containers</Heading>
      <table className="w-full"><tbody>
        <tr className="border-b border-border/60">
          <td className="py-1.5 pr-4 font-medium text-foreground">Engine</td>
          <td className={`py-1.5 pr-4 ${engine ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
            {engine ? `${ENGINE_LABEL[engine.name]} ${engine.version}` : chosen ? `${ENGINE_LABEL[chosen.name]}: ${chosen.note}` : 'none usable'}
          </td>
          <td className="py-1.5 text-right">
            <select value={settings.engine} onChange={(e) => saveSettings({ engine: e.target.value })} aria-label="Container engine"
              className="rounded-sm border border-border bg-background px-2 py-1 text-[12.5px] text-foreground">
              <option value="auto">Automatic</option>
              {engines.map((e) => <option key={e.name} value={e.name}>{ENGINE_LABEL[e.name]} ({e.available ? e.version : e.note})</option>)}
            </select>
          </td>
        </tr>
        <tr className="border-b border-border/60">
          <td className="py-1.5 pr-4 font-medium text-foreground">GPUs</td>
          <td className="py-1.5 text-muted-foreground" colSpan={2}>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="accent-primary" checked={!!settings.gpu} onChange={(e) => saveSettings({ gpu: e.target.checked })} />
              Pass GPUs to containers
            </label>
          </td>
        </tr>
      </tbody></table>

      {!engine && (
        <div className="mt-4">
          <p className="text-muted-foreground">
            {settings.engine === 'auto' ? 'No container engine works on this machine.' : `${ENGINE_LABEL[settings.engine]} is chosen but does not work here; choose Automatic or install it.`}
            {' '}Install one, start it, then check again:
          </p>
          <ul className="mt-2 space-y-1">
            {ENGINE_INSTALL.map(([name, where, url]) => (
              <li key={name}><a className="font-medium text-foreground underline" href={url} target="_blank" rel="noreferrer">{name}</a> <span className="text-muted-foreground">· {where}</span></li>
            ))}
          </ul>
        </div>
      )}

      <table className="mt-4 w-full">
        <thead>
          <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
            <th className="py-1.5 pr-3 font-normal">Model image</th>
            <th className="py-1.5 pr-3 font-normal">Size</th>
            <th className="py-1.5 pr-3 font-normal">Used by</th>
            <th className="py-1.5 pr-3 font-normal">On this machine</th>
            <th className="py-1.5 font-normal" />
          </tr>
        </thead>
        <tbody>
          {images.map((img) => {
            const job = jobs[img.image];
            const busy = job?.state === 'running';
            const status = busy ? `${job.message} · ${elapsed((job.now || Date.now()) - job.startedAt)}`
              : img.present ? 'yes' : job?.state === 'failed' ? `fetch failed: ${job.error}` : 'no, fetched on first use';
            return (
              <tr key={img.image} className="border-b border-border/60 align-top">
                <td className="py-1.5 pr-3">
                  <div className="break-all font-medium text-foreground">{img.name}</div>
                  {img.publisher && <div className="text-[12px] text-muted-foreground">{img.publisher}</div>}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-muted-foreground">{img.localSize || (img.sizeGB != null ? `about ${img.sizeGB} GB` : '')}</td>
                <td className="py-1.5 pr-3 text-muted-foreground">{img.methods.map((m) => m.label).join(', ')}</td>
                <td className={`py-1.5 pr-3 ${img.present ? 'text-emerald-600 dark:text-emerald-400' : job?.state === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{status}</td>
                <td className="whitespace-nowrap py-1.5 text-right">
                  {img.present
                    ? <Btn onClick={() => remove(img)} disabled={!engine || busy}>Remove</Btn>
                    : <Btn onClick={() => fetchNow(img)} disabled={!engine || busy}>{busy ? 'Fetching…' : 'Fetch now'}</Btn>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error && <p className="mt-2 text-destructive">{error}</p>}
      <p className="mt-3 text-[12.5px] text-muted-foreground">
        {engine && !['docker', 'podman'].includes(engine.name) && <>Images are kept as .sif files in {data.imageDir}. </>}
        How HydroClaw runs these images: <button type="button" className="underline hover:text-foreground" onClick={() => openGuide('docker')}>Containers guide</button>
      </p>
    </section>
  );
}

function EnvironmentSection() {
  const [infra, setInfra] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (refresh) => {
    setLoading(true);
    try { setInfra(await (await authenticatedFetch(`/api/hydro-plan/infra${refresh ? '?refresh=1' : ''}`)).json()); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(false); }, [load]);

  const row = (name, item, detail) => (
    <tr key={name} className="border-b border-border/60">
      <td className="py-1.5 pr-4 font-medium text-foreground">{name}</td>
      <td className={`py-1.5 pr-4 ${item?.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
        {item?.available ? (item.version || 'available') : 'not found'}
      </td>
      <td className="py-1.5 text-muted-foreground">{detail}</td>
    </tr>
  );

  if (!infra) return <p className="text-[13px] text-muted-foreground">{loading ? 'Checking this machine…' : 'Could not read the environment.'}</p>;
  const { runtimes = {}, tools = {}, credentials = {} } = infra;
  return (
    <div className="max-w-3xl space-y-8 text-[13px]">
      <section>
        <Heading note="Methods run in HydroClaw's private environments, never in your global Python or R.">Runtimes</Heading>
        <table className="w-full"><tbody>
          {row('Python', runtimes.python, runtimes.python?.env || 'set up with: node scripts/setup-python-env.js')}
          {row('R', runtimes.r, runtimes.r?.env || <>install R from <a className="underline" href={runtimes.r?.install} target="_blank" rel="noreferrer">CRAN</a>, then node scripts/setup-r-env.js</>)}
          {row('Node', runtimes.node, runtimes.node?.env)}
        </tbody></table>
      </section>
      <ContainersSection refreshKey={infra.checkedAt} />
      <HeadroomSection />
      <section>
        <Heading note="Used to render the manuscript to .docx and LaTeX. Without them HydroClaw writes .docx and .tex directly.">Documents</Heading>
        <table className="w-full"><tbody>
          {row('Quarto', tools.quarto, tools.quarto?.available ? '' : tools.quarto?.install)}
          {row('Pandoc', tools.pandoc, tools.pandoc?.note || '')}
          {row('TeX', tools.tex, tools.tex?.available ? '' : tools.tex?.install)}
        </tbody></table>
      </section>
      <section>
        <Heading note="HydroClaw only checks that these exist; it never reads, asks for or stores the keys.">Data access</Heading>
        <table className="w-full"><tbody>
          {Object.entries(CREDENTIALS).map(([k, [name, where]]) => row(name, { available: credentials[k], version: 'present' }, where))}
        </tbody></table>
      </section>
      <div className="flex items-center gap-3">
        <Btn onClick={() => load(true)} disabled={loading}>{loading ? 'Checking…' : 'Check again'}</Btn>
        <span className="text-[12px] text-muted-foreground">Checked {new Date(infra.checkedAt).toLocaleString()} · {infra.platform}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Shell

function Settings({ isOpen, onClose, projects = [], initialTab = 'agent' }) {
  const [section, setSection] = useState('agent');

  useEffect(() => {
    if (!isOpen) return undefined;
    const tab = LEGACY_TAB[initialTab] || initialTab;
    setSection(SECTIONS.some((s) => s.id === tab) ? tab : 'agent');
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-login-modal]')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, initialTab, onClose]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/80 p-0 md:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex h-full w-full max-w-6xl flex-col border border-border bg-background shadow-xl md:h-[min(46rem,calc(100vh-3rem))]" role="dialog" aria-label="Settings">
        <header className="flex items-baseline justify-between gap-4 border-b border-border px-5 pb-3 pt-4">
          <h2 className="hc-wordmark text-[22px] text-foreground">Settings</h2>
          <button onClick={onClose} className="hc-link" aria-label="Close settings"><X className="h-5 w-5" /></button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav className="hc-caps flex shrink-0 gap-4 overflow-x-auto border-b border-border px-5 py-2 text-[13px] md:w-52 md:flex-col md:gap-1 md:border-b-0 md:border-r md:py-4">
            {SECTIONS.map((s) => (
              <button key={s.id} onClick={() => setSection(s.id)} aria-current={section === s.id ? 'page' : undefined}
                className="hc-link whitespace-nowrap py-1 text-left">
                {s.label}
                <span className="hidden text-[11px] normal-case tracking-normal text-muted-foreground/80 md:block">{s.note}</span>
              </button>
            ))}
          </nav>
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4 md:px-7">
            {section === 'agent' && <AgentSection projects={projects} />}
            {section === 'studies' && <StudiesSection />}
            {section === 'environment' && <EnvironmentSection />}
            {section === 'compute' && <ComputePanel mode="settings" />}
            {section === 'messaging' && <MessagingContent />}
            {section === 'versions' && <div className="hc-flat max-w-2xl"><GitSettings /></div>}
          </main>
        </div>
      </div>
    </div>
  );
}

export default Settings;
