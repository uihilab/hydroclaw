import { useState, useEffect } from 'react';
import { GitBranch, RefreshCw, Upload, Link2, AlertTriangle, Check, X, ExternalLink, Cloud } from 'lucide-react';
import { authenticatedFetch } from '../utils/api';

const btn = 'px-3 py-1.5 text-sm rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${btn} bg-primary text-primary-foreground hover:bg-primary/90`;
const secondary = `${btn} border border-border hover:bg-accent`;
const input = 'w-full px-2 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary/40';
const GCM_URL = 'https://github.com/git-ecosystem/git-credential-manager';

const openVersionsSettings = () => window.openSettings?.('versions');

function slugify(name) {
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '').slice(0, 100);
  return slug || 'study';
}

const validName = (v) => /^[A-Za-z0-9._-]{1,100}$/.test(v) && !/^[-.]/.test(v);
const formatMB = (bytes) => `${Math.round(bytes / 1048576)} MB`;

async function getJson(url) {
  return (await authenticatedFetch(url)).json();
}

async function postJson(url, body) {
  const response = await authenticatedFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  return response.json();
}

function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="p-2 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300">
      <p className="font-medium">{error.error}</p>
      {error.details && <p className="mt-1 text-xs break-words whitespace-pre-wrap">{error.details}</p>}
    </div>
  );
}

function NoBrowserSignIn() {
  return (
    <p className="text-muted-foreground">
      Git has no browser sign-in for GitHub here, so the first push asks for a GitHub sign-in or token.
      For browser sign-in, install{' '}
      <a href={GCM_URL} target="_blank" rel="noreferrer" className="underline text-primary inline-flex items-center gap-0.5">
        Git Credential Manager <ExternalLink className="w-3 h-3" />
      </a>.
    </p>
  );
}

// Shown in the Versions tab when the study has no version history yet.
export function StartHistoryCard({ project, onStarted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await postJson('/api/git/start-history', { project });
      if (data.success) onStarted?.(data.largeFiles || []);
      else setError(data);
    } catch (e) {
      setError({ error: 'Could not start version history', details: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground px-6 py-12">
      <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-6">
        <GitBranch className="w-8 h-8 opacity-40" />
      </div>
      <h3 className="text-lg font-medium mb-2 text-center text-foreground">No version history yet</h3>
      <p className="text-sm text-center leading-relaxed mb-6 max-w-md">
        Version history records the study's scope, plans, scripts, run records, results, and manuscript each time you commit.
        Downloaded data, caches, and files over 50 MB stay out; data requests (dataset.json) stay in.
      </p>
      <button onClick={start} disabled={busy} className={primary}>
        {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
        <span>{busy ? 'Starting...' : 'Start version history'}</span>
      </button>
      {error && (
        <div className="mt-4 p-3 rounded-lg border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300 max-w-md">
          <p className="font-medium">{error.error}</p>
          {error.code === 'NO_IDENTITY' ? (
            <p className="mt-1">
              Commits need a name and email.{' '}
              <button onClick={openVersionsSettings} className="underline">Set them in Settings → Versions</button>.
            </p>
          ) : error.details && <p className="mt-1 break-words">{error.details}</p>}
        </div>
      )}
    </div>
  );
}

export function LargeFilesNotice({ files, onDismiss }) {
  if (!files?.length) return null;
  return (
    <div className="m-3 p-3 rounded-lg border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 text-sm text-amber-800 dark:text-amber-200">
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-medium">Left out of version history (over 50 MB):</p>
          <ul className="mt-1 space-y-0.5">
            {files.map((f) => <li key={f.path} className="font-mono text-xs break-all">{f.path} ({formatMB(f.size)})</li>)}
          </ul>
          <p className="mt-1 text-xs">They are listed in the study's .gitignore.</p>
        </div>
        <button onClick={onDismiss} className="p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded" title="Dismiss">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

// Shown in the Versions tab when the study has commits but no remote.
export function PublishCard({ project, studyName, onDone }) {
  const [gh, setGh] = useState(null);
  const [owner, setOwner] = useState('');
  const [name, setName] = useState(slugify(studyName));
  const [visibility, setVisibility] = useState('private');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    getJson('/api/git/github/status')
      .then((s) => { if (alive) { setGh(s); setOwner(s.owners?.[0] || ''); } })
      .catch(() => { if (alive) setGh({ connected: false, browserSignIn: false }); });
    return () => { alive = false; };
  }, []);

  useEffect(() => { setName(slugify(studyName)); }, [studyName]);

  const connect = async () => {
    setBusy('signin');
    setError(null);
    try {
      const data = await postJson('/api/git/github/connect');
      if (data.success) { setGh((g) => ({ ...g, connected: true, account: data.account, owners: data.owners })); setOwner(data.owners?.[0] || ''); }
      else setError(data);
    } catch (e) {
      setError({ error: 'Sign-in failed', details: String(e) });
    } finally {
      setBusy(null);
    }
  };

  const run = async (kind, endpoint, body) => {
    setBusy(kind);
    setError(null);
    try {
      const data = await postJson(endpoint, body);
      if (data.success) onDone?.();
      else setError(data);
    } catch (e) {
      setError({ error: 'Request failed', details: String(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="m-3 p-3 rounded-lg border border-border bg-card space-y-3 text-sm">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Cloud className="w-4 h-4" /> Publish to GitHub
      </div>
      {gh === null ? (
        <p className="text-muted-foreground flex items-center gap-2"><RefreshCw className="w-3 h-3 animate-spin" /> Checking GitHub sign-in...</p>
      ) : gh.connected ? (
        <div className="space-y-2">
          <div className="flex gap-2">
            <select value={owner} onChange={(e) => setOwner(e.target.value)} className={`${input} w-auto`} aria-label="Owner">
              {(gh.owners || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            <span className="self-center text-muted-foreground">/</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={input} aria-label="Repository name" />
          </div>
          {!validName(name) && <p className="text-xs text-red-600 dark:text-red-400">Use letters, digits, ".", "_" and "-".</p>}
          <div className="flex items-center gap-4 text-muted-foreground">
            {['private', 'public'].map((v) => (
              <label key={v} className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={visibility === v} onChange={() => setVisibility(v)} />
                {v === 'private' ? 'Private' : 'Public'}
              </label>
            ))}
          </div>
          <button
            className={primary}
            disabled={!!busy || !owner || !validName(name)}
            onClick={() => run('create', '/api/git/github/create-repo', { project, owner, name, visibility, description: studyName })}
          >
            {busy === 'create' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Create repository and push
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {!gh.browserSignIn && <NoBrowserSignIn />}
          <button className={secondary} disabled={!!busy} onClick={connect}>
            {busy === 'signin' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
            {busy === 'signin' ? 'Finish the sign-in in your browser...' : 'Sign in to GitHub'}
          </button>
        </div>
      )}

      <div className="pt-3 border-t border-border space-y-2">
        <div className="flex items-center gap-2 font-medium text-foreground"><Link2 className="w-4 h-4" /> Connect existing repository</div>
        <div className="flex gap-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/name.git" className={input} aria-label="Repository URL" />
          <button
            className={secondary}
            disabled={!!busy || !url.trim()}
            onClick={() => run('connect', '/api/git/connect-remote', { project, url: url.trim() })}
          >
            {busy === 'connect' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
            Connect
          </button>
        </div>
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

// Settings -> Versions: git's credential helper and the GitHub sign-in through it.
export function GitHubConnect() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = async () => {
    try {
      setStatus(await getJson('/api/git/github/status'));
    } catch (e) {
      setStatus({ helper: null, browserSignIn: false, connected: false });
    }
  };

  useEffect(() => { load(); }, []);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await postJson('/api/git/github/connect');
      if (data.success) setStatus((s) => ({ ...s, connected: true, account: data.account, owners: data.owners }));
      else setError(data);
    } catch (e) {
      setError({ error: 'Sign-in failed', details: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <Cloud className="h-5 w-5" />
        <h3 className="text-lg font-semibold">GitHub</h3>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Studies are published to GitHub with git alone. Sign-in goes through git's credential helper in your browser;
        HydroClaw never sees your password and does not store a token.
      </p>
      <div className="p-4 border rounded-lg bg-card space-y-3 text-sm">
        {status === null ? (
          <p className="text-muted-foreground flex items-center gap-2"><RefreshCw className="w-3 h-3 animate-spin" /> Checking git...</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              Credential helper: <code className="font-mono text-xs bg-muted/50 px-1 rounded">{status.helper || 'none'}</code>
            </p>
            {!status.browserSignIn && <NoBrowserSignIn />}
            {status.connected ? (
              <p className="flex items-center gap-2 text-green-700 dark:text-green-400">
                <Check className="w-4 h-4" /> Connected as <strong>{status.account}</strong>
              </p>
            ) : (
              <button onClick={connect} disabled={busy} className={primary}>
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                {busy ? 'Finish the sign-in in your browser...' : 'Connect GitHub'}
              </button>
            )}
            <ErrorBox error={error} />
          </>
        )}
      </div>
    </div>
  );
}
