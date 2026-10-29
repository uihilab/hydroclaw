import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Download, Play, RefreshCw, Save, CheckCircle2, AlertTriangle, BarChart3 } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// The benchmark, operated from the platform: settings, data, task checks, the
// run queue (each run is a HydroClaw project and session), and results.

type Config = {
  workRoot: string; claudeModel: string; endpointId: string; maxTurns: number; timeoutMin: number; promoteThreshold: number;
  inputs: Record<string, string>;
};
type Task = { id: string; workflow: string; title: string; difficulty: number; sites: number; reference: string };
type Check = { task: string; ok: boolean; error?: string; sites?: number | null };
type DataJob = { running: boolean; workflows: string[]; log: string[]; startedAt: string | null; finishedAt: string | null; exitCode: number | null };
type RunRef = { id: string; task: string; arm: string; condition: string; rep: number; startedAt?: string };
type Done = RunRef & { fraction?: number; tokens?: number; wallSec?: number; error?: string };
type Status = { running: RunRef | null; pending: RunRef[]; done: Done[] };
type Row = { task: string; arm: string; condition: string; n: number; fraction: number | null; reproduced: number; tokens: number | null; costUsd: number | null; wallSec: number | null; turns: number | null; runRecords: number | null; failures: number; models: string[] };

const INPUT_LABELS: Record<string, string> = {
  bench_inputs: 'Benchmark inputs folder (downloaded data)',
  bench_references: 'Benchmark references folder (published values; never shown to agents)',
  coverage: 'Method-coverage fixtures (one folder per graph method: case.json and inputs; expected values go under the references folder)',
  hydrosuite_domain_mean: 'HydroSuite domain-mean series (domain_southern.parquet)',
  hydrosuite_repo: 'HydroSuite-Analysis repository (local clone)',
  hydrosuite_tables: 'HydroSuite published tables (paper/tables)',
};
const ARM_LABELS: Record<string, string> = {
  'claude-scaffold': 'Claude + HydroClaw',
  'claude-control': 'Claude, scaffold off',
  'endpoint-scaffold': 'Custom endpoint + HydroClaw',
  'endpoint-control': 'Custom endpoint, scaffold off',
};
const DATA_WORKFLOWS = [
  { id: 'camels', label: 'Hydrologic signatures (CAMELS)' },
  { id: 'b17c', label: 'Flood frequency (Bulletin 17C, Maine)' },
  { id: 'spi', label: 'Drought (SPI, nClimDiv)' },
  { id: 'et0', label: 'Reference ET (AgriMet)' },
  { id: 'coverage', label: 'Method coverage (about 40 graph methods, all domains)' },
];

const pct = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(100 * x)}%`);
const num = (x: number | null | undefined) => (x == null ? '—' : Math.round(x).toLocaleString());

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authenticatedFetch(`/api/experiments${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border border-border rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`px-2.5 py-1 rounded-md border text-xs ${on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
      {label}
    </button>
  );
}

export default function BenchmarkView() {
  const [config, setConfig] = useState<Config | null>(null);
  const [saved, setSaved] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [arms, setArms] = useState<string[]>([]);
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [data, setData] = useState<DataJob | null>(null);
  const [dataPick, setDataPick] = useState<string[]>(['b17c', 'spi', 'et0']);
  const [camelsZip, setCamelsZip] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [figure, setFigure] = useState<string | null>(null);
  const [pickTasks, setPickTasks] = useState<string[]>([]);
  const [pickArms, setPickArms] = useState<string[]>(['claude-scaffold', 'claude-control']);
  const [pickConds, setPickConds] = useState<string[]>(['cold']);
  const [reps, setReps] = useState(1);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const say = (ok: boolean, text: string) => setMessage({ ok, text });
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const loadAll = useCallback(async () => {
    const [c, t, s, d, sum] = await Promise.all([
      api<{ saved: boolean; config: Config }>('/config'),
      api<{ tasks: Task[]; arms: string[] }>('/tasks'),
      api<Status>('/status'),
      api<DataJob>('/data'),
      api<{ rows: Row[] }>('/summary').catch(() => ({ rows: [] })),
    ]);
    setConfig({ ...c.config, inputs: { ...Object.fromEntries(Object.keys(INPUT_LABELS).map((k) => [k, ''])), ...c.config.inputs } });
    setSaved(c.saved);
    setTasks(t.tasks);
    setArms(t.arms);
    setStatus(s);
    setData(d);
    setRows(sum.rows);
  }, []);

  useEffect(() => { loadAll().catch((e) => say(false, e.message)); }, [loadAll]);

  // Live queue and download progress.
  const live = Boolean(status?.running || status?.pending.length || data?.running);
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(async () => {
      try {
        const [s, d] = await Promise.all([api<Status>('/status'), api<DataJob>('/data')]);
        setStatus(s);
        setData(d);
        if (!s.running && !s.pending.length) setRows((await api<{ rows: Row[] }>('/summary')).rows);
      } catch { /* keep polling */ }
    }, 4000);
    return () => clearInterval(t);
  }, [live]);

  const saveSettings = async () => {
    if (!config) return;
    setBusy(true);
    try {
      const r = await api<{ config: Config }>('/config', { method: 'PUT', body: JSON.stringify(config) });
      setConfig({ ...config, ...r.config, inputs: { ...config.inputs, ...r.config.inputs } });
      setSaved(true);
      say(true, 'Settings saved.');
    } catch (e: any) { say(false, e.message); } finally { setBusy(false); }
  };

  const checkTasks = async () => {
    setBusy(true);
    try {
      const r = await api<{ tasks: Check[] }>('/check', { method: 'POST' });
      setChecks(Object.fromEntries(r.tasks.map((x) => [x.task, x])));
      const bad = r.tasks.filter((x) => !x.ok).length;
      say(bad === 0, bad ? `${bad} task(s) not ready; see the list below.` : 'All tasks are ready.');
      setTasks((await api<{ tasks: Task[] }>('/tasks')).tasks);
    } catch (e: any) { say(false, e.message); } finally { setBusy(false); }
  };

  const download = async () => {
    try {
      setData(await api<DataJob>('/data', { method: 'POST', body: JSON.stringify({ workflows: dataPick, camelsZip: camelsZip || null }) }));
      say(true, 'Download started.');
    } catch (e: any) { say(false, e.message); }
  };

  const queue = async () => {
    try {
      const r = await api<{ queued: number; batch: string }>('/runs', { method: 'POST', body: JSON.stringify({ tasks: pickTasks, arms: pickArms, conditions: pickConds, reps }) });
      say(true, `Queued ${r.queued} runs (${r.batch}). Each run appears in the sidebar as a project.`);
      setStatus(await api<Status>('/status'));
    } catch (e: any) { say(false, e.message); }
  };

  const makeFigure = async () => {
    setBusy(true);
    try {
      await api('/figure', { method: 'POST' });
      const res = await authenticatedFetch('/api/experiments/figure.png');
      if (res.ok) setFigure(URL.createObjectURL(await res.blob()));
      say(true, 'Figure written (also copied to manuscript/figures).');
    } catch (e: any) { say(false, e.message); } finally { setBusy(false); }
  };

  const workflows = useMemo(() => [...new Set(tasks.map((t) => t.workflow))], [tasks]);
  const queuedCount = pickTasks.length * pickArms.length * reps * pickConds.length;

  if (!config) return <div className="p-6 text-sm text-muted-foreground">Loading benchmark…</div>;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Benchmark</h2>
          <p className="text-sm text-muted-foreground">
            Each run is one workflow over its sites, done by one agent in its own HydroClaw project, and scored against published values.
            Scaffold arms compute only through HydroClaw; control arms run the same agent without HydroClaw's tools, instructions or skills.
          </p>
        </div>
        {message && <div className={`text-sm ${message.ok ? 'text-muted-foreground' : 'text-red-600 dark:text-red-400'}`}>{message.text}</div>}

        <Section title="1. Setup" right={<Button size="sm" onClick={saveSettings} disabled={busy}><Save className="w-4 h-4 mr-1" />Save</Button>}>
          {!saved && <p className="text-xs text-amber-600">Not saved yet: review the folders and save.</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Object.keys(config.inputs).map((k) => (
              <label key={k} className="space-y-1 text-xs text-muted-foreground md:col-span-2">
                {INPUT_LABELS[k] || k}
                <Input value={config.inputs[k] || ''} onChange={(e) => setConfig({ ...config, inputs: { ...config.inputs, [k]: e.target.value } })} />
              </label>
            ))}
            <label className="space-y-1 text-xs text-muted-foreground">Runs folder<Input value={config.workRoot} onChange={(e) => setConfig({ ...config, workRoot: e.target.value })} /></label>
            <label className="space-y-1 text-xs text-muted-foreground">Claude model<Input value={config.claudeModel} onChange={(e) => setConfig({ ...config, claudeModel: e.target.value })} /></label>
            <label className="space-y-1 text-xs text-muted-foreground">Custom endpoint id (Settings → Agents → Custom Endpoint)<Input value={config.endpointId} onChange={(e) => setConfig({ ...config, endpointId: e.target.value })} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-muted-foreground">Max turns<Input type="number" value={config.maxTurns} onChange={(e) => setConfig({ ...config, maxTurns: Number(e.target.value) })} /></label>
              <label className="space-y-1 text-xs text-muted-foreground">Timeout (min)<Input type="number" value={config.timeoutMin} onChange={(e) => setConfig({ ...config, timeoutMin: Number(e.target.value) })} /></label>
            </div>
          </div>
        </Section>

        <Section title="2. Data" right={<Button size="sm" onClick={download} disabled={!saved || data?.running}><Download className="w-4 h-4 mr-1" />{data?.running ? 'Downloading…' : 'Download'}</Button>}>
          <p className="text-xs text-muted-foreground">Inputs and published references go to separate folders; columns holding published answers are removed from inputs. Sites are chosen by fixed rules and written into the tasks.</p>
          <div className="flex flex-wrap gap-2">
            {DATA_WORKFLOWS.map((w) => <Toggle key={w.id} on={dataPick.includes(w.id)} label={w.label} onClick={() => toggle(dataPick, setDataPick, w.id)} />)}
          </div>
          {dataPick.includes('camels') && (
            <label className="block space-y-1 text-xs text-muted-foreground">
              CAMELS time series zip (basin_timeseries_v1p2_metForcing_obsFlow.zip, 3.4 GB, Zenodo record 15529996); without it only the reference and site list are prepared
              <Input value={camelsZip} placeholder="C:/Downloads/basin_timeseries_v1p2_metForcing_obsFlow.zip" onChange={(e) => setCamelsZip(e.target.value)} />
            </label>
          )}
          {data && data.log.length > 0 && (
            <pre className="text-xs bg-muted rounded-md p-2 max-h-40 overflow-auto whitespace-pre-wrap">{data.log.join('\n')}</pre>
          )}
        </Section>

        <Section title="3. Tasks" right={<Button size="sm" variant="outline" onClick={checkTasks} disabled={busy || !saved}><RefreshCw className="w-4 h-4 mr-1" />Check</Button>}>
          {workflows.map((wf) => (
            <div key={wf} className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{wf}</div>
              {tasks.filter((t) => t.workflow === wf).map((t) => {
                const c = checks[t.id];
                return (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={pickTasks.includes(t.id)} onChange={() => toggle(pickTasks, setPickTasks, t.id)} />
                    <span className="text-foreground">{t.title}</span>
                    <span className="text-xs text-muted-foreground">{t.sites ? `${t.sites} sites` : ''}</span>
                    {c && (c.ok ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <span className="flex items-center gap-1 text-xs text-red-600"><AlertTriangle className="w-3.5 h-3.5" />{c.error}</span>)}
                  </label>
                );
              })}
            </div>
          ))}
        </Section>

        <Section title="4. Run" right={<Button size="sm" onClick={queue} disabled={!saved || !pickTasks.length || !pickArms.length}><Play className="w-4 h-4 mr-1" />Queue {queuedCount ? `${queuedCount} runs` : ''}</Button>}>
          <div className="flex flex-wrap gap-2">{arms.map((a) => <Toggle key={a} on={pickArms.includes(a)} label={ARM_LABELS[a] || a} onClick={() => toggle(pickArms, setPickArms, a)} />)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <Toggle on={pickConds.includes('cold')} label="Empty library (cold)" onClick={() => toggle(pickConds, setPickConds, 'cold')} />
            <Toggle on={pickConds.includes('warm')} label="Learned library (warm)" onClick={() => toggle(pickConds, setPickConds, 'warm')} />
            <span className="text-xs text-muted-foreground ml-2">Repetitions</span>
            <Input type="number" className="w-20 h-8" value={reps} min={1} onChange={(e) => setReps(Math.max(1, Number(e.target.value) || 1))} />
          </div>
          <p className="text-xs text-muted-foreground">Runs go one at a time. Warm runs need a cold run of the same arm that reproduced ≥95 % of the cells; control arms have no warm runs.</p>
          {status && (status.running || status.pending.length > 0 || status.done.length > 0) && (
            <div className="space-y-1 text-xs">
              {status.running && <div className="text-foreground">Running: {status.running.task} · {ARM_LABELS[status.running.arm] || status.running.arm} · {status.running.condition} · r{status.running.rep}</div>}
              {status.pending.length > 0 && <div className="text-muted-foreground">{status.pending.length} queued</div>}
              {status.done.slice().reverse().slice(0, 12).map((d) => (
                <div key={d.id} className="text-muted-foreground">
                  {d.task} · {ARM_LABELS[d.arm] || d.arm} · {d.condition} · r{d.rep}: {pct(d.fraction)} of cells, {num(d.tokens)} tokens, {d.wallSec ?? '—'} s{d.error ? ` · ${d.error}` : ''}
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="5. Results" right={<Button size="sm" variant="outline" onClick={makeFigure} disabled={busy || !rows.length}><BarChart3 className="w-4 h-4 mr-1" />Figure</Button>}>
          {rows.length === 0 ? <p className="text-xs text-muted-foreground">No finished runs yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted-foreground border-b border-border">
                  <tr>{['Task', 'Arm', 'Library', 'Runs', 'Cells', 'Reproduced', 'Tokens', 'Cost', 'Min', 'Turns', 'Run records'].map((h) => <th key={h} className="text-left font-medium py-1 pr-3">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.task}${r.arm}${r.condition}`} className="border-b border-border/50">
                      <td className="py-1 pr-3">{r.task}</td>
                      <td className="pr-3">{ARM_LABELS[r.arm] || r.arm}</td>
                      <td className="pr-3">{r.condition}</td>
                      <td className="pr-3">{r.n}</td>
                      <td className="pr-3">{pct(r.fraction)}</td>
                      <td className="pr-3"><Badge variant="secondary">{r.reproduced}/{r.n}</Badge></td>
                      <td className="pr-3">{num(r.tokens)}</td>
                      <td className="pr-3">{r.costUsd == null ? '—' : `$${r.costUsd.toFixed(2)}`}</td>
                      <td className="pr-3">{r.wallSec == null ? '—' : (r.wallSec / 60).toFixed(1)}</td>
                      <td className="pr-3">{num(r.turns)}</td>
                      <td className="pr-3">{num(r.runRecords)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {figure && <img src={figure} alt="Benchmark comparison" className="w-full rounded-md border border-border bg-white" />}
        </Section>
      </div>
    </div>
  );
}
