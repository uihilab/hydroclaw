import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Play, RefreshCw, Trash2 } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// An OpenAI API key for HydroClaw's own agent loop: saved as the endpoint
// "openai" (api.openai.com/v1, chat completions), which becomes the active
// Custom Endpoint in the chat. The key is kept on the server
// (~/.hydroclaw/endpoints.json) and never sent back to the browser.

const ID = 'openai';
const URL = 'https://api.openai.com/v1';

export default function OpenAIKeyContent() {
  const [saved, setSaved] = useState(null);
  const [key, setKey] = useState('');
  const [models, setModels] = useState([]);
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = async () => {
    const d = await authenticatedFetch('/api/agent/endpoints').then((r) => r.json());
    const ep = (d.endpoints || []).find((e) => e.id === ID) || null;
    setSaved(ep ? { ...ep, active: d.active === ID } : null);
    if (ep) setModel((m) => m || ep.model);
    return ep;
  };
  useEffect(() => { load().catch(() => {}); }, []);

  const listModels = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const d = await authenticatedFetch('/api/agent/openai/models', { method: 'POST', body: JSON.stringify(key.trim() ? { apiKey: key.trim() } : {}) }).then((r) => r.json());
      if (!d.ok) throw new Error(d.error);
      setModels(d.models);
      if (!d.models.includes(model)) setModel(d.models[0] || '');
      setMessage({ ok: true, text: `${d.models.length} chat models available to this key.` });
    } catch (e) {
      setMessage({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const saveAndTest = async () => {
    setBusy(true);
    setMessage(null);
    try {
      // A masked value keeps the stored key when no new key was typed.
      const headers = { Authorization: key.trim() ? `Bearer ${key.trim()}` : '••••' };
      const s = await authenticatedFetch('/api/agent/endpoints', { method: 'POST', body: JSON.stringify({
        id: ID, label: `OpenAI ${model}`, format: 'openai', url: URL, model, params: {}, contextTokens: 128000, headers,
      }) }).then((r) => r.json());
      if (!s.ok) throw new Error(s.error);
      setKey('');
      await load();
      setMessage({ ok: true, text: 'Saved. Sending one short request…' });
      const t = await authenticatedFetch(`/api/agent/endpoints/${ID}/test`, { method: 'POST' }).then((r) => r.json());
      setMessage(t.ok
        ? { ok: true, text: `${model} replied "${t.reply}" in ${t.seconds.toFixed(1)} s. Choose Custom Endpoint in a study's chat to use it.` }
        : { ok: false, text: `Saved, but the test failed: ${t.error}` });
    } catch (e) {
      setMessage({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    await authenticatedFetch(`/api/agent/endpoints/${ID}`, { method: 'DELETE' });
    setSaved(null);
    setModels([]);
    setModel('');
    setMessage({ ok: true, text: 'Key removed from this HydroClaw instance.' });
  };

  const canList = key.trim() || saved;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Use an OpenAI API key with HydroClaw's own agent loop: the model gets the study instructions and HydroClaw's tools
        (no shell), and HydroClaw runs the tools it calls. The key is stored on this HydroClaw server
        (<code>~/.hydroclaw/endpoints.json</code>) and is not shown again; usage is billed to the key's OpenAI project.
      </p>

      {saved && (
        <div className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
          <span>Saved: <strong>{saved.model}</strong>{saved.active ? ' (active Custom Endpoint)' : ''}. Key on file.</span>
          <Button size="sm" variant="outline" onClick={remove} disabled={busy}><Trash2 className="mr-1 h-4 w-4" />Remove key</Button>
        </div>
      )}

      <div className="space-y-4 rounded-lg border border-border p-4">
        <div className="space-y-1">
          <label className="text-sm text-muted-foreground">API key {saved ? '(leave empty to keep the saved one)' : ''}</label>
          <Input type="password" autoComplete="off" placeholder="sk-…" value={key} onChange={(e) => setKey(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm text-muted-foreground">Model</label>
          <div className="flex gap-2">
            <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" value={model} onChange={(e) => setModel(e.target.value)}>
              {!models.length && <option value={model}>{model || 'List the models first'}</option>}
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <Button variant="outline" onClick={listModels} disabled={busy || !canList}><RefreshCw className="mr-1 h-4 w-4" />List models</Button>
          </div>
        </div>
        <Button onClick={saveAndTest} disabled={busy || !model || !canList}><Play className="mr-1 h-4 w-4" />Save and test</Button>
        {message && <p className={`text-sm ${message.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{message.text}</p>}
      </div>
    </div>
  );
}
