import { useCallback, useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Input } from '../ui/input';
import { LogIn, Server, Key, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { authenticatedFetch } from '../../utils/api';
import CustomEndpointsContent from './CustomEndpointsContent';
import OpenAIKeyContent from './OpenAIKeyContent';

const neutral = {
  bgClass: '',
  borderClass: 'border-border',
  textClass: 'text-foreground',
  subtextClass: 'text-muted-foreground',
  buttonClass: 'bg-primary hover:opacity-90',
};
const agentConfig = {
  claude: { name: 'Claude Code', cliCommand: 'claude', ...neutral },
  codex: { name: 'Codex', cliCommand: 'codex', ...neutral },
  gemini: { name: 'Antigravity (Gemini)', cliCommand: 'agy', ...neutral },
};

// Providers reached over an HTTP API rather than a CLI login: local model
// servers, cloud APIs keyed by an environment variable, and any
// OpenAI-compatible endpoint. Status comes from /api/cli/<id>/status.
const apiProviderConfig = {
  ollama: { name: 'Ollama', kind: 'local', how: 'Runs locally on port 11434. Install from https://ollama.com and start it; HydroClaw lists the models it serves.' },
  lmstudio: { name: 'LM Studio', kind: 'local', how: 'Runs locally on port 1234. Start the local server in LM Studio (Developer tab).' },
  groq: { name: 'Groq', kind: 'key', envVar: 'GROQ_API_KEY' },
  together: { name: 'Together AI', kind: 'key', envVar: 'TOGETHER_API_KEY' },
  mistral: { name: 'Mistral', kind: 'key', envVar: 'MISTRAL_API_KEY' },
  fireworks: { name: 'Fireworks', kind: 'key', envVar: 'FIREWORKS_API_KEY' },
  'openai-compatible': { name: 'Custom provider (OpenAI-compatible)', kind: 'url', how: 'Any endpoint that implements the OpenAI chat API (vLLM, llama.cpp server, OpenRouter, an internal gateway...). The base URL is shared with the chat provider selector.' },
};

const BASE_URL_KEY = 'openai-compat-baseurl';

// Installed and published versions of the agent CLIs, and notices such as a
// retired CLI; one request per page load (the server caches for 12 hours).
let healthRequest = null;
const loadHealth = (refresh) => {
  if (refresh || !healthRequest) healthRequest = authenticatedFetch(`/api/cli/health${refresh ? '?refresh=1' : ''}`).then((r) => r.json()).catch(() => null);
  return healthRequest;
};

function CliVersionStatus({ agent }) {
  const [health, setHealth] = useState(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => { loadHealth(false).then(setHealth); }, []);
  const row = health?.clis?.find((c) => c.id === agent);
  if (!row) return null;
  const refresh = async () => { setChecking(true); setHealth(await loadHealth(true)); setChecking(false); };
  return (
    <div className="space-y-2 rounded-lg border border-border p-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-medium text-foreground">{row.name} <code className="ml-1 text-xs text-muted-foreground">{row.command}</code></div>
          <div className="text-muted-foreground">
            {row.installed ? `Version ${row.version}${row.via ? ` (${row.via})` : ''}` : 'Not installed'}
            {row.latest ? (row.updateAvailable ? `; ${row.latest} is available` : '; up to date') : ''}
            {row.replaces?.installed ? `. ${row.replaces.name} ${row.replaces.version} is also installed${row.active === row.replaces.command ? ' and in use' : ''}.` : ''}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={checking}><RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />Check</Button>
      </div>
      {(!row.installed || row.updateAvailable) && (
        <pre className="overflow-x-auto rounded bg-muted px-3 py-2 text-xs"><code>{row.installed ? row.update : row.install}</code></pre>
      )}
      {row.notices.map((n) => <p key={n} className="border-l-2 border-amber-500 pl-2.5 text-[13px] text-muted-foreground">{n}</p>)}
      {row.docs && <a className="text-xs text-primary hover:underline" href={row.docs} target="_blank" rel="noopener noreferrer">Install and sign-in guide</a>}
    </div>
  );
}

function ApiProviderContent({ agent }) {
  const config = apiProviderConfig[agent];
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  const [baseUrl, setBaseUrl] = useState(() => {
    try { return localStorage.getItem(BASE_URL_KEY) || ''; } catch { return ''; }
  });

  const check = useCallback(async () => {
    if (config.kind === 'url' && !baseUrl.trim()) {
      setStatus({ available: false, reason: 'Enter a base URL first' });
      return;
    }
    setChecking(true);
    try {
      const query = config.kind === 'url' ? `?baseUrl=${encodeURIComponent(baseUrl.trim().replace(/\/+$/, ''))}` : '';
      const res = await authenticatedFetch(`/api/cli/${agent}/status${query}`);
      setStatus(await res.json());
    } catch (err) {
      setStatus({ available: false, reason: err.message });
    } finally {
      setChecking(false);
    }
  }, [agent, baseUrl, config.kind]);

  useEffect(() => {
    setStatus(null);
    if (config.kind !== 'url') check();
    // Re-check only when the provider changes, not on every base-URL keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent]);

  const saveBaseUrl = (value) => {
    setBaseUrl(value);
    try { localStorage.setItem(BASE_URL_KEY, value); } catch {}
  };

  const ok = status?.available;
  return (
    <div className="space-y-6">

      <div className="border border-border rounded-lg p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm">
            <div className="font-medium text-foreground">Connection</div>
            <div className="text-muted-foreground">
              {checking ? 'Checking...'
                : !status ? 'Not checked yet'
                : ok ? (status.models?.length ? `Available, ${status.models.length} model${status.models.length > 1 ? 's' : ''}` : 'Available')
                : status.reason || (config.kind === 'key' ? `${config.envVar} is not set` : 'Not reachable')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {status && !checking && (
              <Badge variant={ok ? 'success' : 'secondary'} className={ok ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300'}>
                {ok ? 'Connected' : 'Not connected'}
              </Badge>
            )}
            <Button size="sm" variant="outline" onClick={check} disabled={checking}>
              <RefreshCw className={`w-4 h-4 mr-1 ${checking ? 'animate-spin' : ''}`} />Check
            </Button>
          </div>
        </div>

        {config.kind === 'url' && (
          <div className="border-t border-border pt-4 space-y-2">
            <label className="text-sm text-muted-foreground flex items-center gap-1"><Server className="w-3.5 h-3.5" />Base URL</label>
            <Input placeholder="http://localhost:8000/v1" value={baseUrl} onChange={(e) => saveBaseUrl(e.target.value)} />
          </div>
        )}

        <div className="border-t border-border pt-4 text-sm text-muted-foreground">
          {config.kind === 'key'
            ? <>Set <code className="font-mono text-xs bg-muted px-1 py-0.5 rounded">{config.envVar}</code> in HydroClaw&apos;s <code className="font-mono text-xs">.env</code> file and restart the server. The key stays on this machine.</>
            : config.how}
        </div>

        {ok && status.models?.length > 0 && (
          <div className="border-t border-border pt-4">
            <div className="text-sm font-medium text-foreground mb-2">Models</div>
            <div className="flex flex-wrap gap-1.5">
              {status.models.slice(0, 30).map((m) => (
                <span key={m} className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">{m}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AccountContent(props) {
  if (props.agent === 'openai-compatible') return <CustomEndpointsContent />;
  if (props.agent === 'openai') return <OpenAIKeyContent />;
  if (apiProviderConfig[props.agent]) return <ApiProviderContent agent={props.agent} />;
  if (!agentConfig[props.agent]) return null;
  return <CliAccountContent {...props} />;
}

function CliAccountContent({ agent, authStatus, onLogin }) {
  const { t } = useTranslation('settings');
  const config = agentConfig[agent];
  const cliMissing = authStatus?.cliAvailable === false;
  const installHint = authStatus?.installHint;

  const [customApiUrl, setCustomApiUrl] = useState('');
  const [customApiToken, setCustomApiToken] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);

  const handleVerifyCustomApi = async () => {
    setIsVerifying(true);
    setVerifyResult(null);
    try {
      const res = await authenticatedFetch('/api/cli/claude/verify-custom-api', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: customApiUrl.trim() || undefined,
          token: customApiToken.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setVerifyResult({ success: true, message: data.message || 'Custom API verified and applied.' });
      } else {
        setVerifyResult({ success: false, message: data.error || 'Verification failed' });
      }
    } catch (err) {
      setVerifyResult({ success: false, message: err.message });
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <CliVersionStatus agent={agent} />

      <div className={`${config.bgClass} border ${config.borderClass} rounded-lg p-4`}>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className={`font-medium ${config.textClass}`}>
                {t('agents.connectionStatus')}
              </div>
              <div className={`text-sm ${config.subtextClass}`}>
                {authStatus?.loading ? (
                  t('agents.authStatus.checkingAuth')
                ) : cliMissing ? (
                  t('agents.authStatus.cliMissing', { command: authStatus?.cliCommand || config.cliCommand })
                ) : authStatus?.authenticated ? (
                  t('agents.authStatus.loggedInAs', { email: authStatus.email || t('agents.authStatus.authenticatedUser') })
                ) : (
                  t('agents.authStatus.notConnected')
                )}
              </div>
            </div>
            <div>
              {authStatus?.loading ? (
                <Badge variant="secondary" className="bg-gray-100 dark:bg-gray-800">
                  {t('agents.authStatus.checking')}
                </Badge>
              ) : cliMissing ? (
                <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                  {t('agents.authStatus.installRequired')}
                </Badge>
              ) : authStatus?.authenticated ? (
                <Badge variant="success" className="bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                  {t('agents.authStatus.connected')}
                </Badge>
              ) : (
                <Badge variant="secondary" className="bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300">
                  {t('agents.authStatus.disconnected')}
                </Badge>
              )}
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <div>
                <div className={`font-medium ${config.textClass}`}>
                  {authStatus?.authenticated ? t('agents.login.reAuthenticate') : t('agents.login.title')}
                </div>
                <div className={`text-sm ${config.subtextClass}`}>
                  {authStatus?.authenticated
                    ? t('agents.login.reAuthDescription')
                    : cliMissing
                      ? t('agents.login.installDescription', { agent: config.name })
                    : t('agents.login.description', { agent: config.name })}
                </div>
              </div>
              <Button
                onClick={onLogin}
                className={`${config.buttonClass} text-white`}
                size="sm"
                disabled={authStatus?.loading || cliMissing}
              >
                <LogIn className="w-4 h-4 mr-2" />
                {authStatus?.authenticated ? t('agents.login.reLoginButton') : t('agents.login.button')}
              </Button>
            </div>
          </div>

          {cliMissing && installHint && (
            <div className="border-t border-border pt-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="font-medium">{t('agents.install.title')}</div>
                <div className="mt-1">{installHint}</div>
                <div className="mt-2 font-mono text-xs">{authStatus?.cliCommand || config.cliCommand}</div>
              </div>
            </div>
          )}

          {agent === 'claude' && (
            <div className="border-t border-border pt-4">
              <div className="flex items-center gap-2 mb-3">
                <Server className="w-4 h-4 text-muted-foreground" />
                <div className="font-medium text-foreground">Use an Anthropic API key instead of signing in</div>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-sm text-muted-foreground block mb-1">API Base URL</label>
                  <Input
                    placeholder="https://api.anthropic.com (default)"
                    value={customApiUrl}
                    onChange={e => setCustomApiUrl(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-sm text-muted-foreground block mb-1 flex items-center gap-1">
                    <Key className="w-3.5 h-3.5" /> API Token
                  </label>
                  <Input
                    type="password"
                    placeholder="sk-ant-..."
                    value={customApiToken}
                    onChange={e => setCustomApiToken(e.target.value)}
                  />
                </div>
                <Button
                  onClick={handleVerifyCustomApi}
                  disabled={isVerifying || !customApiToken.trim()}
                  size="sm"
                  variant="outline"
                  className="w-full"
                >
                  {isVerifying ? 'Verifying...' : 'Verify & Save'}
                </Button>
                {verifyResult && (
                  <div className={`text-sm ${verifyResult.success ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                    {verifyResult.message}
                  </div>
                )}
              </div>
            </div>
          )}

          {authStatus?.error && !cliMissing && !/not authenticated/i.test(authStatus.error) && (
            <div className="border-t border-border pt-4">
              <div className="text-sm text-red-600 dark:text-red-400">
                {t('agents.error', { error: authStatus.error })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
