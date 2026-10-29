import { useCallback, useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Input } from '../ui/input';
import { Plus, Trash2, Play, Save } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// Model endpoints for HydroClaw's own agent loop (server/agent/). The active
// endpoint is what the chat's "Custom Endpoint" provider talks to. Saved on the
// server (~/.hydroclaw/endpoints.json); header values are never sent back here.

const BLANK = {
  id: null,
  label: '',
  format: 'job',
  url: '',
  model: '',
  appId: 'hydroclaw',
  responsePath: 'result.response',
  params: '{\n  "num_ctx": 16384,\n  "num_predict": 4096\n}',
  contextTokens: 16384,
  maxSteps: 12,
  headerName: '',
  headerValue: '',
};

const toForm = (ep) => {
  const [headerName = '', headerValue = ''] = Object.entries(ep.headers || {})[0] || [];
  return {
    ...BLANK,
    ...ep,
    params: JSON.stringify(ep.params || {}, null, 2),
    headerName,
    headerValue,
  };
};

const field = 'text-sm text-muted-foreground';
const box = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground';

export default function CustomEndpointsContent() {
  const [list, setList] = useState({ active: null, endpoints: [] });
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    const res = await authenticatedFetch('/api/agent/endpoints');
    const data = await res.json();
    setList(data);
    return data;
  }, []);

  useEffect(() => {
    load().then((data) => {
      const active = data.endpoints.find((e) => e.id === data.active);
      if (active) setForm(toForm(active));
    }).catch((e) => setMessage({ ok: false, text: e.message }));
  }, [load]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    setMessage(null);
    let params;
    try { params = form.params.trim() ? JSON.parse(form.params) : {}; } catch (e) {
      setMessage({ ok: false, text: `Parameters are not valid JSON: ${e.message}` });
      return null;
    }
    const body = {
      id: form.id || undefined,
      label: form.label || form.model,
      format: form.format,
      url: form.url.trim(),
      model: form.model.trim(),
      appId: form.appId.trim(),
      responsePath: form.responsePath.trim(),
      params,
      contextTokens: Number(form.contextTokens),
      maxSteps: Number(form.maxSteps),
      headers: form.headerName.trim() ? { [form.headerName.trim()]: form.headerValue } : {},
    };
    setBusy(true);
    try {
      const res = await authenticatedFetch('/api/agent/endpoints', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      setForm(toForm(data.endpoint));
      await load();
      setMessage({ ok: true, text: `Saved. "${data.endpoint.label}" is the active custom endpoint.` });
      return data.endpoint;
    } catch (e) {
      setMessage({ ok: false, text: e.message });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    const ep = await save();
    if (!ep) return;
    setBusy(true);
    setMessage({ ok: true, text: 'Sending one short request…' });
    try {
      const res = await authenticatedFetch(`/api/agent/endpoints/${ep.id}/test`, { method: 'POST' });
      const data = await res.json();
      setMessage(data.ok
        ? { ok: true, text: `Replied "${data.reply}" in ${data.seconds.toFixed(1)} s (${data.usage.input} prompt + ${data.usage.output} output tokens).` }
        : { ok: false, text: `Failed after ${data.seconds.toFixed(1)} s: ${data.error}` });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!form.id) { setForm(BLANK); return; }
    await authenticatedFetch(`/api/agent/endpoints/${form.id}`, { method: 'DELETE' });
    const data = await load();
    const next = data.endpoints.find((e) => e.id === data.active);
    setForm(next ? toForm(next) : BLANK);
    setMessage(null);
  };

  const select = async (ep) => {
    await authenticatedFetch(`/api/agent/endpoints/${ep.id}/activate`, { method: 'POST' });
    await load();
    setForm(toForm(ep));
    setMessage(null);
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        For models without an agent CLI. HydroClaw runs the agent loop itself: it sends the model the project
        instructions and the HydroClaw tool list, runs the tool calls the model asks for (HydroClaw tools and project
        files, no shell), and returns the results until the model answers. Choose <strong>Custom Endpoint</strong> in
        the chat to use the active one.
      </p>

      {list.endpoints.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {list.endpoints.map((ep) => (
            <button key={ep.id} type="button" onClick={() => select(ep)}
              className={`px-3 py-1.5 rounded-md border text-sm ${ep.id === list.active ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
              {ep.label}{ep.id === list.active && <Badge className="ml-2" variant="secondary">active</Badge>}
            </button>
          ))}
          <Button size="sm" variant="outline" onClick={() => { setForm(BLANK); setMessage(null); }}>
            <Plus className="w-4 h-4 mr-1" />New
          </Button>
        </div>
      )}

      <div className="border border-border rounded-lg p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className={field}>Name</label>
            <Input placeholder="Tulane lab Qwen" value={form.label} onChange={set('label')} />
          </div>
          <div className="space-y-1">
            <label className={field}>Request format</label>
            <select className={box} value={form.format} onChange={set('format')}>
              <option value="job">Job API (one prompt in, text out)</option>
              <option value="openai">OpenAI chat completions</option>
            </select>
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className={field}>{form.format === 'job' ? 'Job URL' : 'Base URL (…/v1)'}</label>
            <Input placeholder={form.format === 'job' ? 'https://example.edu/lab/infer/v1/jobs' : 'http://localhost:8000/v1'} value={form.url} onChange={set('url')} />
          </div>
          <div className="space-y-1">
            <label className={field}>Model</label>
            <Input placeholder="qwen3.6:27b" value={form.model} onChange={set('model')} />
          </div>
          {form.format === 'job' && (
            <div className="space-y-1">
              <label className={field}>App ID</label>
              <Input value={form.appId} onChange={set('appId')} />
            </div>
          )}
          {form.format === 'job' && (
            <div className="space-y-1">
              <label className={field}>Response text path</label>
              <Input value={form.responsePath} onChange={set('responsePath')} />
            </div>
          )}
          <div className="space-y-1">
            <label className={field}>Context window (tokens)</label>
            <Input type="number" value={form.contextTokens} onChange={set('contextTokens')} />
          </div>
          <div className="space-y-1">
            <label className={field}>Max tool steps per message</label>
            <Input type="number" value={form.maxSteps} onChange={set('maxSteps')} />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className={field}>Model parameters (JSON, sent as {form.format === 'job' ? '"params"' : 'extra request fields'})</label>
            <textarea className={`${box} font-mono h-24`} value={form.params} onChange={set('params')} />
          </div>
          <div className="space-y-1">
            <label className={field}>Auth header name (optional)</label>
            <Input placeholder="Authorization" value={form.headerName} onChange={set('headerName')} />
          </div>
          <div className="space-y-1">
            <label className={field}>Auth header value</label>
            <Input type="password" placeholder="Bearer …" value={form.headerValue} onChange={set('headerValue')} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button size="sm" onClick={save} disabled={busy}><Save className="w-4 h-4 mr-1" />Save</Button>
          <Button size="sm" variant="outline" onClick={test} disabled={busy}><Play className="w-4 h-4 mr-1" />Save and test</Button>
          <Button size="sm" variant="ghost" onClick={remove} disabled={busy}><Trash2 className="w-4 h-4 mr-1" />{form.id ? 'Delete' : 'Clear'}</Button>
        </div>
        {message && (
          <div className={`text-sm ${message.ok ? 'text-muted-foreground' : 'text-red-600 dark:text-red-400'}`}>{message.text}</div>
        )}
        <p className="text-xs text-muted-foreground">
          The context window must match what the server gives the model (for Ollama-based servers, <code>num_ctx</code> in
          the parameters). HydroClaw fits the instructions, tool list and conversation into it.
        </p>
      </div>
    </div>
  );
}
