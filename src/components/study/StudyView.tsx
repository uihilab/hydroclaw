import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MapContainer, CircleMarker, Rectangle, useMapEvents, useMap } from 'react-leaflet';
import OpenFreeMapLayer from '../maps/OpenFreeMapLayer';
import 'leaflet/dist/leaflet.css';
import {
  MapPin, Database, FlaskConical, BarChart3, BookOpen, CheckCircle2, AlertTriangle, Loader2, Circle, XCircle,
  Play, RefreshCw, MessageSquare, ChevronDown, ChevronRight, FileText, ShieldCheck, ArrowRight, Calendar, Ruler, Plus, X,
} from 'lucide-react';
import type { Project } from '../../types/app';
import { authenticatedFetch } from '../../utils/api';
import FigureViewer from './FigureViewer';
import { queueWorkspaceQaDraft } from '../../utils/workspaceQa';
import LayeredGraph, { GraphLegend, STATE_BG, type GraphNode, type GraphNodeState, type StateTone } from '../graph/LayeredGraph';
import { neighbourhood, NEIGHBOURHOOD_COLUMNS, type CapabilityDetail, type Citation } from '../graph/neighbourhood';
import ManuscriptWorkspace from './ManuscriptWorkspace';

// The study, end to end: Scope → Data → Analysis → Results → Manuscript.
// A study is one paper and can ask several questions; Data, Analysis and
// Results show the selected question, Scope and Manuscript the whole study.
// Everything shown here is read from the files the agent works from
// (workflow_brief.json, .hydroclaw/questions.json and each question's plan,
// pipelines, run records, Reporting/paper/) via GET /api/hydro-plan/study, so
// the chat and this view always describe the same study. Actions either run directly (build/run the
// plan, assemble the manuscript) or hand a precise request to the agent.

type StageId = 'scope' | 'data' | 'analysis' | 'results' | 'manuscript';
type Option = {
  kind: 'skill' | 'package'; key: string; runtime: string; method: string; availability: string;
  validated: boolean; established?: boolean; reasons: string[]; citation?: string | null; status?: string;
  references?: string[]; docs?: string | null; image?: string | null; sizeGB?: number | null; publisher?: string | null;
};
type PlanStep = {
  id: string; baseId?: string; each?: Record<string, string> | null; capability: string; label: string; purpose: string | null;
  status: string; skipReason?: string; optional: boolean; dependsOn?: string[]; params?: Record<string, unknown>;
  chosen: Option | null; alternatives: Option[]; dataAvailability?: { status: string; detail?: string } | null;
};
type Hole = { capability: string; step: string; purpose: string | null; candidates: { source: string; function: string; doc?: string | null }[] };
type StageUsage = { weighted: number; budget: number | null; turns: number };
type Usage = { total: number; remaining: number; paused?: boolean; budget: { total: number; source: string; estimate?: number; hardCap?: number; limit?: number }; byStage: Record<string, StageUsage>; compression?: { tokensSaved: number; requests: number; percent: number } | null };
type InducedSkill = { id: string; scope: string; status: string; capabilities: string[]; source: { repo?: string | null; path?: string | null; commit?: string; function?: string } | null; validation?: { result: string; value: string } | null };
type DatasetInfo = { id: string; scope: string; format: string; files: number; sizeGB: number | null; variables: string[] };
type KeyResult = { label: string; value: string; detail?: string | null };
type RunTask = {
  id: string; skill: string; capability: string | null; purpose: string | null; runtime: string | null; status: string;
  error?: string | null; claims?: { passed: string[]; failed: string[]; valid: boolean | null } | null;
  outputFile: string | null; provenanceFile: string | null; keyResults: KeyResult[];
  cached?: boolean; startedAt?: string | null; completedAt?: string | null;
};
/** What the next run does with a step: reuse its cached result, run it, or run it only if an upstream output changes. */
type NextRun = Record<string, 'reuse' | 'run' | 'maybe'>;
type Scope = {
  studyArea?: { type?: string; name?: string; site?: string; sites?: string[]; lat?: number; lon?: number; areaKm2?: number;
    bbox?: { west: number; south: number; east: number; north: number } };
  period?: { start?: string; end?: string }; confirmed?: boolean;
  domains?: { id: string; name?: string }[];
  units?: 'si' | 'us' | null; unitsUsed?: 'si' | 'us';
};
type QuestionInfo = {
  id: string; text: string; places: string[] | null; period: { start?: string | null; end?: string | null } | null;
  plan: { title: string; status: string; steps: number; waitingOn: string[]; recipe: string | null; goal: string | null } | null;
  run: { status: string; startedAt: string; completedAt: string | null } | null;
  stages: { data: string; analysis: string; results: string }; tokens: number;
};
type Study = {
  workflow: { id: string; title: string; description?: string; recipe: string | null; datasets: string[]; outputs?: string[] } | null;
  title: string | null;
  question: string | null;
  questions: QuestionInfo[];
  activeQuestion: string | null;
  selectedQuestion: string | null;
  scope: Scope | null;
  plan: { title: string; status: string; goal?: { capability?: string; variables?: string[] } | null; missingScope: string[]; waitingOn?: string[]; warnings: string[]; steps: PlanStep[]; holes?: Hole[]; recipe?: { id: string; title: string } | null; estimatedSeconds: number;
    schedule?: { waves: string[][]; critical: string[]; wallSeconds: number; serialSeconds: number } } | null;
  latestRun: { swarmId: string; status: string; startedAt: string; completedAt?: string; startedBy?: 'agent' | 'page' | null; tasks: RunTask[] } | null;
  nextRun?: NextRun | null;
  stages: Record<StageId, { status: string }>;
  nextAction: { stage: StageId; text: string; prompt: string | null; question?: string };
  checks: { step: string; check: string; passed: boolean }[];
  runs: { record: string; skill: string; methodId: string | null; runtime: string; ok: boolean; error: string | null; startedAt: string; outputs: string[] }[];
  decisions: { at: string; what: string; why: string | null; question?: string }[];
  figures: { path: string; data?: string }[];
  manuscript: { dir: string; files: string[]; openSlots: string[]; staleSlots?: string[]; hasQmd: boolean } | null;
  review: { overallReady: boolean; summary: string | null; issues: number } | null;
  usage?: Usage | null;
  datasets?: DatasetInfo[];
  inducedSkills?: InducedSkill[];
};

const STAGES: { id: StageId; label: string; icon: React.ElementType; blurb: string }[] = [
  { id: 'scope', label: 'Scope', icon: MapPin, blurb: 'Study area and period' },
  { id: 'data', label: 'Data', icon: Database, blurb: 'Retrieval and coverage' },
  { id: 'analysis', label: 'Analysis', icon: FlaskConical, blurb: 'Methods and tools' },
  { id: 'results', label: 'Results', icon: BarChart3, blurb: 'Numbers, figures, checks' },
  { id: 'manuscript', label: 'Manuscript', icon: BookOpen, blurb: 'Paper and review' },
];

const RUNTIME_CHIP: Record<string, string> = {
  python: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-800',
  r: 'bg-indigo-50 text-indigo-800 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-200 dark:ring-indigo-800',
  node: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-800',
};
const RUNTIME_NAME: Record<string, string> = { python: 'Python', r: 'R', node: 'JavaScript' };

const isFetch = (cap?: string | null) => !!cap?.startsWith('fetch.');
const isFigure = (cap?: string | null) => !!cap?.startsWith('figure.');

type Schedule = NonNullable<NonNullable<Study['plan']>['schedule']>;

type Run = NonNullable<Study['latestRun']>;

// A step's state: during a run, where it is in the run; between runs, what the
// next run will do with it (a step that failed always runs again).
const LIVE: Record<string, GraphNodeState> = {
  running: { label: 'Running', tone: 'running' }, failed: { label: 'Failed', tone: 'bad' },
  skipped: { label: 'Skipped: upstream failed', tone: 'muted' }, pending: { label: 'Waiting', tone: 'muted' },
};
const NEXT: Record<string, { state: GraphNodeState; why: string }> = {
  reuse: { state: { label: 'Reuses its result', tone: 'reused' }, why: 'The next run reuses its result: same tool, script, parameters and input files.' },
  run: { state: { label: 'Reruns', tone: 'warn' }, why: 'The next run runs it: its tool, script, parameters or inputs changed, or it has no earlier result.' },
  maybe: { state: { label: 'May rerun', tone: 'warn' }, why: 'The next run runs it only if a step it depends on, which runs, produces a different output.' },
};
function stepState(step: PlanStep, task: RunTask | undefined, live: boolean, next?: NextRun | null): { state?: GraphNodeState; why?: string } {
  if (live) {
    if (!task) return {};
    if (task.status === 'complete') return { state: task.cached ? { label: 'Reused', tone: 'reused' } : { label: 'Done', tone: 'good' } };
    return { state: LIVE[task.status] };
  }
  if (task?.status === 'failed') return { state: { label: 'Failed · reruns', tone: 'bad' }, why: `The last run failed here${task.error ? `: ${task.error.slice(0, 160)}` : ''}.` };
  const n = next?.[step.id];
  if (n) return NEXT[n];
  if (task?.status === 'complete') return { state: task.cached ? { label: 'Reused', tone: 'reused' } : { label: 'Done', tone: 'good' } };
  if (task?.status === 'skipped') return { state: { label: 'Skipped · reruns', tone: 'warn' } };
  return {};
}

const at = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const WHO: Record<string, string> = { agent: 'started by the agent from the chat', page: 'started from this page' };
const TONE_ORDER: StateTone[] = ['running', 'bad', 'good', 'reused', 'warn', 'muted'];

/** The plan as a graph in waves (a column's steps run at once), with assumption checks and looks at the data dashed. */
function PlanGraph({ steps, schedule, selected, onSelect, run, nextRun }: {
  steps: PlanStep[]; schedule?: Schedule; selected?: string | null; onSelect?: (id: string) => void; run?: Run | null; nextRun?: NextRun | null;
}) {
  const critical = new Set(schedule?.critical || []);
  const live = run?.status === 'running';
  const taskOf = new Map((run?.tasks || []).map((t) => [t.id, t]));
  const states = new Map(steps.map((s) => [s.id, stepState(s, taskOf.get(s.id), live, nextRun)]));
  const nodes: GraphNode[] = steps.map((s) => {
    const dataset = typeof s.params?.dataset === 'string' ? s.params.dataset : null;
    const check = s.optional && s.id.startsWith('check_');
    const kind: GraphNode['kind'] = isFetch(s.capability) || dataset ? 'data'
      : !s.chosen ? 'hole' : check ? 'check' : isFigure(s.capability) ? 'output' : 'method';
    const how = s.chosen ? `${s.chosen.method || s.chosen.key} (${s.chosen.runtime})` : 'no implementation yet';
    // A step that runs a published model image says which, and whether the first run downloads it.
    const image = s.chosen?.runtime === 'container' && s.chosen.image
      ? `Runs in ${s.chosen.image.split('@')[0]}${s.chosen.availability === 'ready' ? ' (on this machine)' : s.chosen.sizeGB ? ` (about ${s.chosen.sizeGB} GB, downloaded on first run)` : ' (downloaded on first run)'}`
      : null;
    const { state, why } = states.get(s.id) || {};
    return { id: s.id, label: dataset || s.label, sub: kind === 'data' ? s.capability : how, kind, state,
      tag: kind === 'output' ? 'Figure' : kind === 'hole' ? 'No implementation' : image ? 'Container' : undefined,
      title: [s.label, s.capability, how, image, s.purpose, critical.has(s.id) ? 'On the longest chain: it sets the run time.' : null,
        state ? `${state.label}${why ? `. ${why}` : ''}` : null].filter(Boolean).join('\n') };
  });
  const edges = steps.flatMap((s) => (s.dependsOn || []).map((d) => ({ from: d, to: s.id, dashed: s.optional })));
  // Per wave: how many of its steps are in each state.
  const waves = schedule?.waves.length ? schedule.waves : [steps.map((s) => s.id)];
  const tally = (ids: string[]) => {
    const counts = new Map<string, { tone: StateTone; n: number }>();
    for (const id of ids) {
      const st = states.get(id)?.state;
      if (!st) continue;
      const c = counts.get(st.label) || { tone: st.tone, n: 0 };
      c.n += 1;
      counts.set(st.label, c);
    }
    return [...counts.entries()].sort((a, b) => TONE_ORDER.indexOf(a[1].tone) - TONE_ORDER.indexOf(b[1].tone));
  };
  const anyState = [...states.values()].some((x) => x.state);
  return (
    <div className="space-y-2">
      <LayeredGraph nodes={nodes} edges={edges} maxHeight={anyState ? 480 : 420} selected={selected} onNodeClick={onSelect}
        columnLabels={schedule && schedule.waves.length > 1 ? Object.fromEntries(schedule.waves.map((_, i) => [i, `Wave ${i + 1}`])) : undefined} />
      <GraphLegend kinds={['data', 'method', 'check', 'output', 'hole']} labels={{ output: 'Figure' }} />
      {anyState && (
        <div className="space-y-1.5 rounded-md border border-border/60 p-3">
          <p className="text-xs text-foreground">
            {live ? `Running since ${at(run?.startedAt)}` : run ? `Last run ${at(run.startedAt)}–${at(run.completedAt)}: ${run.status}` : 'Not run yet'}
            {run?.startedBy ? `, ${WHO[run.startedBy]}` : ''}.{!live && nextRun ? ' The steps show what the next run does with each.' : ''}
          </p>
          <ul className="space-y-1">
            {waves.map((ids, i) => {
              const counts = tally(ids);
              return counts.length ? (
                <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                  <span className="w-14 shrink-0 font-medium text-foreground">{waves.length > 1 ? `Wave ${i + 1}` : 'Steps'}</span>
                  {counts.map(([label, c]) => (
                    <span key={label} className="flex items-center gap-1.5 text-muted-foreground">
                      <span className={`h-2 w-2 rounded-full ${STATE_BG[c.tone]} ${c.tone === 'running' ? 'animate-pulse' : ''}`} />{c.n} {label.toLowerCase()}
                    </span>
                  ))}
                </li>
              ) : null;
            })}
          </ul>
        </div>
      )}
      {schedule?.waves.length ? (
        <p className="text-xs text-muted-foreground">
          The steps of a wave run at once, each as soon as its inputs are in: about {Math.max(1, Math.round(schedule.wallSeconds / 60))} min,
          against {Math.max(1, Math.round(schedule.serialSeconds / 60))} min one step at a time. The longest chain sets it: {schedule.critical.join(' → ')}.
        </p>
      ) : null}
    </div>
  );
}

// ── Small pieces ─────────────────────────────────────────────────────────────
const StatusGlyph: React.FC<{ status?: string; className?: string }> = ({ status, className = 'w-4 h-4' }) => {
  switch (status) {
    case 'done': case 'complete': case 'ready': case 'available':
      return <CheckCircle2 className={`${className} text-emerald-600 dark:text-emerald-400`} aria-label="done" />;
    case 'running':
      return <Loader2 className={`${className} animate-spin text-sky-600 dark:text-sky-400`} aria-label="running" />;
    case 'failed': case 'interrupted': case 'unavailable': case 'data_unavailable': case 'no_tool': case 'no_runnable_option':
      return <XCircle className={`${className} text-red-600 dark:text-red-400`} aria-label="failed" />;
    case 'attention': case 'needs_scope': case 'needs_script': case 'needs_upstream': case 'partial': case 'blocked':
      return <AlertTriangle className={`${className} text-amber-600 dark:text-amber-400`} aria-label="needs attention" />;
    default:
      return <Circle className={`${className} text-muted-foreground/60`} aria-label="to do" />;
  }
};

const RuntimeChip: React.FC<{ runtime?: string | null }> = ({ runtime }) => runtime ? (
  <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${RUNTIME_CHIP[runtime] || 'bg-muted text-foreground ring-border'}`}>
    {RUNTIME_NAME[runtime] || runtime}
  </span>
) : null;

const Badge: React.FC<{ tone: 'good' | 'info' | 'muted' | 'warn'; children: React.ReactNode }> = ({ tone, children }) => {
  const tones = {
    good: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800',
    info: 'bg-slate-50 text-slate-700 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700',
    muted: 'bg-muted text-muted-foreground ring-border',
    warn: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800',
  };
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${tones[tone]}`}>{children}</span>;
};

const Panel: React.FC<{ title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, action, children, className = '' }) => (
  <section className={`border-t border-border ${className}`}>
    {(title || action) && (
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2.5">
        {title && <h3 className="hc-caps min-w-0 text-[13px] font-semibold text-foreground">{title}</h3>}
        {action}
      </header>
    )}
    <div className="py-4">{children}</div>
  </section>
);

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{children}</div>
);

type Bbox = { west: number; south: number; east: number; north: number };
const round4 = (v: number) => Number(v.toFixed(4));

// Region on the map: click one corner, then the opposite one; the box follows
// the pointer in between. Dragging still pans, and Esc cancels.
const RegionDraw: React.FC<{ onBox: (b: Bbox) => void }> = ({ onBox }) => {
  const [start, setStart] = useState<[number, number] | null>(null);
  const [end, setEnd] = useState<[number, number] | null>(null);
  const map = useMapEvents({
    click: (e) => {
      const p: [number, number] = [e.latlng.lat, e.latlng.lng];
      if (!start) { setStart(p); setEnd(p); return; }
      if (p[0] !== start[0] && p[1] !== start[1]) {
        onBox({ south: round4(Math.min(start[0], p[0])), north: round4(Math.max(start[0], p[0])), west: round4(Math.min(start[1], p[1])), east: round4(Math.max(start[1], p[1])) });
      }
      setStart(null);
      setEnd(null);
    },
    mousemove: (e) => { if (start) setEnd([e.latlng.lat, e.latlng.lng]); },
    keydown: (e) => { if (e.originalEvent.key === 'Escape') { setStart(null); setEnd(null); } },
  });
  useEffect(() => {
    const el = map.getContainer();
    el.style.cursor = 'crosshair';
    return () => { el.style.cursor = ''; };
  }, [map]);
  return start && end ? <Rectangle bounds={[start, end]} interactive={false} pathOptions={{ color: '#0369a1', weight: 2, dashArray: '5 4', fillOpacity: 0.1 }} /> : null;
};

const MapClick: React.FC<{ onPick: (lat: number, lon: number) => void }> = ({ onPick }) => {
  useMapEvents({ click: (e) => onPick(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5))) });
  return null;
};

const FitTo: React.FC<{ area?: Scope['studyArea'] }> = ({ area }) => {
  const map = useMap();
  useEffect(() => {
    if (area?.bbox) map.fitBounds([[area.bbox.south, area.bbox.west], [area.bbox.north, area.bbox.east]], { padding: [24, 24] });
    else if (area?.lat != null && area?.lon != null) map.setView([area.lat, area.lon], 8);
  }, [area?.lat, area?.lon, area?.bbox, map]);
  return null;
};

// ── Step card (data + analysis) ──────────────────────────────────────────────
type StepCardProps = {
step: PlanStep;
task?: RunTask;
instances?: { step: PlanStep; task?: RunTask }[];
busy: boolean;
onUse: (stepId: string, key: string) => void;
onAsk: (prompt: string) => void;
};

const instanceStatus = (x: { step: PlanStep; task?: RunTask }) => (x.step.status !== 'ready' ? x.step.status : x.task?.status || 'pending');

const StepCard: React.FC<StepCardProps> = ({ step, task, instances, busy, onUse, onAsk }) => {
  const [open, setOpen] = useState(false);
  const many = instances && instances.length > 1;
  const statuses = many ? instances.map(instanceStatus) : [];
  const status = many
    ? (statuses.includes('failed') ? 'failed' : statuses.includes('running') ? 'running' : statuses.every((x) => x === 'complete') ? 'complete' : statuses.find((x) => x !== 'pending' && x !== 'complete') || 'pending')
    : step.status !== 'ready' ? step.status : task?.status || 'pending';
  const c = step.chosen;
  return (
    <div className={`rounded-lg border bg-background p-4 ${status === 'failed' ? 'border-red-300 dark:border-red-800' : 'border-border'}`}>
      <div className="flex items-start gap-3">
        <StatusGlyph status={status} className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h4 className="text-sm font-semibold text-foreground">{step.purpose || step.label}</h4>
            <span className="text-xs text-muted-foreground">{step.label}</span>
          </div>
          {c ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <RuntimeChip runtime={c.runtime} />
              <span className="font-mono text-xs text-foreground">{c.key}</span>
              {c.validated && <Badge tone="good"><ShieldCheck className="h-3 w-3" />Validated</Badge>}
              {c.status === 'induced' && <Badge tone="warn">Induced, not yet validated</Badge>}
              {c.established && <Badge tone="info">Established package</Badge>}
              {c.availability === 'installs_on_first_use' && <Badge tone="muted">Installs on first use</Badge>}
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">{step.skipReason || 'No tool implements this step yet.'}</p>
          )}
          {c && <p className="mt-2 text-sm text-muted-foreground">{c.method}</p>}
          {many && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {instances.map((x) => (
                <span key={x.step.id} className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  <StatusGlyph status={instanceStatus(x)} className="h-3 w-3" />
                  {Object.values(x.step.each || {}).join(' · ') || x.step.id}
                </span>
              ))}
            </div>
          )}
          {step.dataAvailability?.detail && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><StatusGlyph status={step.dataAvailability.status} className="h-3.5 w-3.5" />{step.dataAvailability.detail}</p>
          )}
          {task?.keyResults?.length ? (
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {task.keyResults.map((k) => (
                <div key={k.label}><div className="text-[11px] uppercase tracking-wide text-muted-foreground">{k.label}</div><div className="text-sm font-semibold text-foreground">{k.value}</div></div>
              ))}
            </div>
          ) : null}
          {task?.claims?.failed?.length ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Checks not met: {task.claims.failed.join(', ')}</p> : null}
          {task?.error && <p className="mt-2 break-words text-xs text-red-700 dark:text-red-300">{task.error.slice(0, 500)}</p>}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {c && (
              <button onClick={() => setOpen(!open)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}Why this tool{step.alternatives.length ? ` · ${step.alternatives.length} alternative${step.alternatives.length > 1 ? 's' : ''}` : ''}
              </button>
            )}
            {task?.status === 'failed' && (
              <button onClick={() => onAsk(`Plan step '${step.id}' failed: ${(task.error || '').slice(0, 300)}. Diagnose and fix it, then re-run.`)} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                <MessageSquare className="h-3.5 w-3.5" />Ask the agent to fix
              </button>
            )}
            {step.status === 'needs_script' && (
              <button onClick={() => onAsk(`Plan step '${step.id}' uses ${c?.key}. Write its script from the method snippet and pass it to plan_study as overrides {"${step.id}": {method, script}}.`)} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                <MessageSquare className="h-3.5 w-3.5" />Ask the agent to write the script
              </button>
            )}
          </div>
          {open && c && (
            <div className="mt-3 space-y-3 rounded-md bg-muted/40 p-3">
              <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{c.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              {step.alternatives.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-foreground">Alternatives</div>
                  {step.alternatives.map((a) => (
                    <div key={a.key} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <RuntimeChip runtime={a.runtime} />
                        <span className="font-mono text-xs">{a.key}</span>
                        {a.validated && <Badge tone="good">Validated</Badge>}
                        {a.kind === 'package' && <Badge tone="info">Package · agent writes script</Badge>}
                        <span className="w-full text-xs text-muted-foreground">{a.method}</span>
                      </div>
                      <button disabled={!!busy || a.availability === 'unavailable'} onClick={() => onUse(step.id, a.key)}
                        className="shrink-0 rounded border border-border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">Use this</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ── Step provenance (a box of the plan graph, clicked) ──────────────────────
// Where a step comes from, read from the method graph: the typed inputs it
// needs together (one hyperedge) and the steps that supply them, the dataset
// with its provider and citation, the methods the graph holds for the
// capability with their references and validation cases, the assumption
// checks and whether this plan runs them, and the capability's wider
// neighbourhood. After a run, the step's output and run record.
type DatasetDetail = {
  id: string; label: string; provider: string | null; produces: Record<string, string>;
  coverage: { space?: string; time?: string; resolution?: string } | null;
  access: { protocol?: string; url?: string } | null; license: string | null; citations: Citation[];
};
const graphCache = new Map<string, Promise<unknown>>();
const graphGet = <T,>(query: string): Promise<T | null> => {
  if (!graphCache.has(query)) {
    graphCache.set(query, authenticatedFetch(`/api/hydro-plan/graph?${query}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return graphCache.get(query) as Promise<T | null>;
};

const Cites: React.FC<{ items: Citation[] }> = ({ items }) => items.length ? (
  <ul className="space-y-0.5 text-xs text-muted-foreground">
    {items.map((r) => <li key={r.id}>{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="hc-link">{r.cite || r.id}</a> : r.cite || r.id}</li>)}
  </ul>
) : null;

const StepChip: React.FC<{ step: PlanStep; onSelect: (id: string) => void }> = ({ step, onSelect }) => (
  <button onClick={() => onSelect(step.id)} title={step.capability}
    className="rounded-md border border-border px-1.5 py-0.5 text-[11.5px] text-foreground hover:bg-muted">{step.label}</button>
);

const ProvSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1.5">
    <h5 className="hc-caps text-[11px] font-semibold text-muted-foreground">{title}</h5>
    {children}
  </section>
);

const StepProvenance: React.FC<{
  step: PlanStep; steps: PlanStep[]; task?: RunTask; projectPath: string; onSelect: (id: string) => void; onClose: () => void;
}> = ({ step, steps, task, projectPath, onSelect, onClose }) => {
  const dataset = typeof step.params?.dataset === 'string' ? step.params.dataset : null;
  const [cap, setCap] = useState<CapabilityDetail | null | undefined>(undefined);
  const [ds, setDs] = useState<DatasetDetail | null>(null);
  useEffect(() => {
    let live = true;
    const scope = `projectPath=${encodeURIComponent(projectPath)}`;
    setCap(undefined);
    setDs(null);
    graphGet<CapabilityDetail>(`capability=${encodeURIComponent(step.capability)}&${scope}`).then((d) => { if (live) setCap(d); });
    if (dataset) graphGet<DatasetDetail>(`dataset=${encodeURIComponent(dataset)}&${scope}`).then((d) => { if (live) setDs(d); });
    return () => { live = false; };
  }, [step.capability, dataset, projectPath]);

  const from = (step.dependsOn || []).map((id) => steps.find((s) => s.id === id)).filter((s): s is PlanStep => !!s);
  const to = steps.filter((s) => s.dependsOn?.includes(step.id));
  const label = (id: string) => cap?.labels?.[id] || id;
  const near = useMemo(() => (cap ? neighbourhood(cap, (id) => cap.labels?.[id] || id) : null), [cap]);
  const stepOfCapability = (id: string) => steps.find((s) => s.capability === id)?.id;
  const c = step.chosen;
  const ports = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => (
    <li key={k} className="text-xs"><span className="text-muted-foreground">{k}: </span><code className="break-all text-foreground">{v}</code></li>
  ));

  return (
    <div className="mt-3 space-y-5 rounded-lg border border-border bg-background p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-foreground">{step.purpose || step.label}</h4>
          <p className="font-mono text-[11px] text-muted-foreground">{step.id} · {step.capability}{cap ? ` · ${cap.label}` : ''}</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      {cap === undefined ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}

      <ProvSection title="Connections in this plan">
        <p className="text-xs text-muted-foreground">The step runs once all of its inputs are in: in the method graph it is one hyperedge, from these typed inputs together to its outputs.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-md border border-border/60 p-3">
            <div className="mb-1 text-xs font-medium text-foreground">Inputs</div>
            {cap && Object.keys(cap.in).length ? <ul className="space-y-0.5">{ports(cap.in)}</ul> : <p className="text-xs text-muted-foreground">None: a data source.</p>}
            {from.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="text-[11px] text-muted-foreground">from</span>{from.map((s) => <StepChip key={s.id} step={s} onSelect={onSelect} />)}</div>}
          </div>
          <div className="rounded-md border border-border/60 p-3">
            <div className="mb-1 text-xs font-medium text-foreground">Outputs</div>
            {cap && <ul className="space-y-0.5">{ports(cap.out)}</ul>}
            {to.length > 0 ? <div className="mt-2 flex flex-wrap items-center gap-1.5"><span className="text-[11px] text-muted-foreground">used by</span>{to.map((s) => <StepChip key={s.id} step={s} onSelect={onSelect} />)}</div>
              : <p className="mt-2 text-xs text-muted-foreground">No later step uses it: a result of the plan.</p>}
          </div>
        </div>
      </ProvSection>

      {ds && (
        <ProvSection title="Data">
          <p className="text-sm text-foreground">{ds.label}{ds.provider ? <span className="text-muted-foreground"> · {ds.provider}</span> : null}</p>
          <p className="text-xs text-muted-foreground">
            {[ds.coverage?.space, ds.coverage?.time, ds.coverage?.resolution].filter(Boolean).join(' · ')}
            {ds.license ? ` · ${ds.license}` : ''}
          </p>
          {ds.access?.url && <p className="break-all text-xs">{/^https?:/.test(ds.access.url) ? <a href={ds.access.url} target="_blank" rel="noreferrer" className="hc-link">{ds.access.url}</a> : <code>{ds.access.url}</code>}</p>}
          <Cites items={ds.citations} />
        </ProvSection>
      )}

      <ProvSection title="Tool chosen for this step">
        {c ? (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <RuntimeChip runtime={c.runtime} />
              <span className="font-mono text-xs text-foreground">{c.key}</span>
              {c.validated && <Badge tone="good"><ShieldCheck className="h-3 w-3" />Validated</Badge>}
              {c.established && <Badge tone="info">Established package</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{c.method}</p>
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{c.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            {c.docs && <p className="text-xs">{/^https?:/.test(c.docs) ? <a href={c.docs} target="_blank" rel="noreferrer" className="hc-link">Documentation</a> : <>Documentation: <code>{c.docs}</code></>}</p>}
          </>
        ) : <p className="text-xs text-muted-foreground">{step.skipReason || 'No tool implements this step yet.'}</p>}
      </ProvSection>

      {cap && cap.methods.length > 0 && (
        <ProvSection title={`Methods the graph holds for ${cap.label}`}>
          <div className="space-y-2">
            {cap.methods.map((m) => (
              <div key={m.id} className="rounded-md border border-border/60 p-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-medium text-foreground">{m.label}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{m.id}</span>
                  {c?.references?.some((r) => m.references.includes(r)) && <Badge tone="good">Same references as the chosen tool</Badge>}
                </div>
                {m.procedure && <p className="mt-1 text-xs text-muted-foreground">{m.procedure}</p>}
                {m.implementations.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{m.implementations.map((i) => <code key={i} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{i}</code>)}</div>}
                {m.validation.map((v) => <p key={v} className="mt-1 text-xs text-muted-foreground">Checked against {v}</p>)}
                <div className="mt-1"><Cites items={m.citations || []} /></div>
              </div>
            ))}
          </div>
        </ProvSection>
      )}

      {cap && cap.assumptions.length > 0 && (
        <ProvSection title="Assumptions and their checks">
          <ul className="space-y-1 text-xs">
            {cap.assumptions.map((a) => {
              const inPlan = a.tests.map((t) => steps.find((s) => s.capability === t)).filter((s): s is PlanStep => !!s);
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-foreground">{a.label || a.id.replace(/_/g, ' ')}</span>
                  {inPlan.length ? <><span className="text-muted-foreground">checked here by</span>{inPlan.map((s) => <StepChip key={s.id} step={s} onSelect={onSelect} />)}</>
                    : <span className="text-amber-700 dark:text-amber-300">not checked in this plan{a.tests.length ? ` (tests: ${a.tests.map(label).join(', ')})` : ''}</span>}
                </li>
              );
            })}
          </ul>
        </ProvSection>
      )}

      {near && (
        <ProvSection title="In the method graph">
          <p className="text-xs text-muted-foreground">One step each way from {cap?.label}: what else can supply its inputs and what else can use its output. Boxes that are steps of this plan open their own provenance.</p>
          <LayeredGraph nodes={near.nodes} edges={near.edges} columnLabels={NEIGHBOURHOOD_COLUMNS} maxHeight={360}
            onNodeClick={(id) => { const s = stepOfCapability(id); if (s) onSelect(s); }} />
          <GraphLegend kinds={['data', 'transform', 'method', 'check', 'output', 'hole']} />
        </ProvSection>
      )}

      {task && (
        <ProvSection title="Last run">
          <p className="flex items-center gap-1.5 text-xs text-foreground"><StatusGlyph status={task.status} className="h-3.5 w-3.5" />{task.status}{task.runtime ? ` · ${RUNTIME_NAME[task.runtime] || task.runtime}` : ''}</p>
          {task.outputFile && <p className="break-all text-xs text-muted-foreground">Output: <code>{task.outputFile}</code></p>}
          {task.provenanceFile && <p className="break-all text-xs text-muted-foreground">Run record (W3C PROV): <code>{task.provenanceFile}</code></p>}
          {task.claims && (task.claims.passed.length > 0 || task.claims.failed.length > 0) && (
            <p className="text-xs text-muted-foreground">Checks met: {task.claims.passed.join(', ') || 'none'}{task.claims.failed.length ? `; not met: ${task.claims.failed.join(', ')}` : ''}</p>
          )}
        </ProvSection>
      )}
    </div>
  );
};


// ── Main view ────────────────────────────────────────────────────────────────
export const StudyView: React.FC<{ selectedProject: Project | null; onNavigateToChat?: () => void }> = ({ selectedProject, onNavigateToChat }) => {
  const project = selectedProject;
  const projectPath = (project as any)?.fullPath || project?.path || '';
  const [study, setStudy] = useState<Study | null>(null);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<StageId | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<{ id: string; title: string; question: string }[]>([]);
  // Any capability of the method graph can be the goal of a plan ('cap:<id>' in the chooser).
  const [graphDomains, setGraphDomains] = useState<{ id: string; label: string; capabilities: { id: string; label: string }[] }[]>([]);
  const [goalVars, setGoalVars] = useState('');
  const [draft, setDraft] = useState<Scope>({});
  const [recipeId, setRecipeId] = useState('');
  // The analysis picker: a ready-made analysis, or a method-graph capability chosen by domain.
  const [pickMode, setPickMode] = useState<'recipe' | 'graph'>('recipe');
  const [pickDomain, setPickDomain] = useState('');
  // The question shown in Data, Analysis and Results (null: the study's active one).
  const [qid, setQid] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState('');
  const [newPlaces, setNewPlaces] = useState<string[]>([]);
  const [figureView, setFigureView] = useState<{ path: string; data: string } | null>(null);

  const load = useCallback(async () => {
    if (!projectPath) return null;
    const r = await authenticatedFetch(`/api/hydro-plan/study?projectPath=${encodeURIComponent(projectPath)}${qid ? `&question=${encodeURIComponent(qid)}` : ''}&predict=1`);
    if (!r.ok) return null;
    const s: Study = await r.json();
    setStudy(s);
    return s;
  }, [projectPath, qid]);

  useEffect(() => {
    setStage(null);
    setQid(null);
    setAdding(false);
  }, [projectPath]);

  useEffect(() => {
    setLoading(true);
    load().then((s) => {
      setDraft(s?.scope || {});
      setRecipeId(s?.plan?.recipe?.id || (s?.plan?.goal?.capability ? `cap:${s.plan.goal.capability}` : '') || (s?.plan || (s?.questions?.length || 0) > 1 ? '' : s?.workflow?.recipe) || '');
      setGoalVars((s?.plan?.goal?.variables || []).join(', '));
      setLoading(false);
    });
  }, [load]);

  useEffect(() => {
    authenticatedFetch('/api/hydro-plan/recipes').then((r) => r.json()).then((d) => setRecipes(d.recipes || [])).catch(() => {});
    authenticatedFetch('/api/hydro-plan/graph?index=1').then((r) => r.json()).then((d) => setGraphDomains(d.domains || [])).catch(() => {});
  }, []);

  // Follow a running pipeline, including one an agent started from chat, for any question.
  const running = study?.latestRun?.status === 'running';
  const anyRunning = running || !!study?.questions?.some((q) => q.run?.status === 'running');
  useEffect(() => {
    if (!anyRunning) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [anyRunning, load]);

  const active: StageId = stage || study?.nextAction?.stage || 'scope';

  const act = async (label: string, request: () => Promise<Response>, after?: (s: Study | null) => void) => {
    setBusy(label);
    setError(null);
    try {
      const r = await request();
      const body = await r.json().catch(() => ({}));
      if (!r.ok) setError(body.error || `${label} failed (HTTP ${r.status})`);
      const s = await load();
      after?.(s);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const post = (url: string, body: unknown, method = 'POST') => () => authenticatedFetch(url, { method, body: JSON.stringify(body) });
  const saveScope = (confirm?: boolean) => act('scope', post('/api/hydro-plan/scope',
    { projectPath, studyArea: draft.studyArea, period: draft.period, units: draft.units ?? null, ...(confirm !== undefined ? { confirm } : {}) }, 'PUT'),
  (s) => { if (s?.scope) setDraft(s.scope); if (confirm) setStage(null); });
  const selected = study?.selectedQuestion || undefined;
  const goalCapability = recipeId.startsWith('cap:') ? recipeId.slice(4) : null;
  useEffect(() => {
    if (!recipeId) return;
    if (!recipeId.startsWith('cap:')) { setPickMode('recipe'); return; }
    setPickMode('graph');
    const dom = graphDomains.find((g) => g.capabilities.some((c) => c.id === recipeId.slice(4)));
    if (dom) setPickDomain(dom.id);
  }, [recipeId, graphDomains]);
  const buildPlan = (overrides?: Record<string, string>) => act('plan', post('/api/hydro-plan/plan', goalCapability
    ? { projectPath, question: selected, goal: { capability: goalCapability, variables: goalVars.split(',').map((v) => v.trim()).filter(Boolean) }, overrides }
    : { projectPath, question: selected, recipeId: recipeId || undefined, overrides }));
  const runPlan = () => act('run', post('/api/hydro-plan/run', { projectPath, question: selected }));

  // Selecting a question also makes it the active one, so the agent's tools default to it.
  const selectQuestion = (id: string) => {
    setQid(id);
    authenticatedFetch(`/api/hydro-plan/questions/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ projectPath, active: true }) }).catch(() => {});
  };
  const addQuestion = async () => {
    setBusy('question');
    setError(null);
    try {
      const r = await authenticatedFetch('/api/hydro-plan/questions', { method: 'POST', body: JSON.stringify({ projectPath, text: newText, places: newPlaces }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setError(body.error || `Adding the question failed (HTTP ${r.status})`); return; }
      setAdding(false);
      setNewText('');
      setNewPlaces([]);
      setQid(body.question.id);
      setStage('analysis');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const setPlaces = (places: string[]) => selected && act('question', post(`/api/hydro-plan/questions/${encodeURIComponent(selected)}`, { projectPath, places }, 'PUT'));
  const assemble = () => act('manuscript', post('/api/hydro-fetch/run', { skillId: 'hydro-assemble-manuscript', projectPath, payload: {} }));

  const pickOption = (stepId: string, key: string) => buildPlan({ ...overridesFromPlan, [stepId]: key });

  const askAgent = (prompt: string) => {
    if (!project) return;
    queueWorkspaceQaDraft(project.name, prompt);
    onNavigateToChat?.();
  };

  const token = typeof window !== 'undefined' ? localStorage.getItem('auth-token') || '' : '';
  const fileUrl = (p: string) => `/api/projects/${encodeURIComponent(project?.name || '')}/files/content?path=${encodeURIComponent(p)}&token=${encodeURIComponent(token)}`;
  const taskFor = useMemo<Record<string, RunTask>>(() => Object.fromEntries((study?.latestRun?.tasks || []).map((t) => [t.id, t])), [study?.latestRun]);
  // The plan box whose provenance is open.
  const [planPick, setPlanPick] = useState<string | null>(null);
  const overridesFromPlan = useMemo(() => Object.fromEntries((study?.plan?.steps || []).filter((s) => s.chosen).map((s) => [s.id, s.chosen!.key])), [study?.plan]);

  if (!project) return <div className="p-8 text-sm text-muted-foreground">Select a project.</div>;
  if (loading && !study) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading study…</div>;
  }

  const area = study?.scope?.studyArea;
  const period = study?.scope?.period;
  const steps = study?.plan?.steps || [];
  const dataSteps = steps.filter((s) => isFetch(s.capability));
  const analysisSteps = steps.filter((s) => !isFetch(s.capability) && !isFigure(s.capability));
  const figureSteps = steps.filter((s) => isFigure(s.capability));
  const next = study?.nextAction;
  const questions = study?.questions || [];
  const many = questions.length > 1;
  const selectedQ = questions.find((q) => q.id === selected) || null;
  const primaryAction = next && (
    next.question && next.question !== selected ? { label: `Go to ${next.question.toUpperCase()}`, run: () => selectQuestion(next.question!), disabled: false }
      : next.stage === 'analysis' && !study?.plan ? (recipeId ? { label: 'Build plan', run: () => buildPlan(), disabled: false } : null)
      : next.stage === 'analysis' && study?.plan?.status === 'ready' && !study?.latestRun ? { label: 'Run plan', run: runPlan, disabled: false }
      : next.stage === 'manuscript' && !study?.manuscript ? { label: 'Assemble manuscript', run: assemble, disabled: false }
      : null);

  // ── Stage panes ───────────────────────────────────────────────────────────
  // Confirming the scope of a workflow study with a recipe also builds its plan (server: planFromWorkflow).
  const autoPlan = !!study?.workflow?.recipe && !study?.plan && !study?.scope?.confirmed && !many;
  const field = 'w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30';
  const d = draft.studyArea || {};
  const setArea = (patch: Partial<NonNullable<Scope['studyArea']>>) => setDraft((x) => ({ ...x, studyArea: { ...(x.studyArea || {}), ...patch } }));
  const setPeriod = (patch: Partial<NonNullable<Scope['period']>>) => setDraft((x) => ({ ...x, period: { ...(x.period || {}), ...patch } }));

  // ── Questions ─────────────────────────────────────────────────────────────
  // A question uses some of the study's places (none chosen: all of them).
  const scopePlaces = [
    ...(study?.scope?.domains || []).map((p) => ({ id: String(p.id), label: p.name || String(p.id) })),
    ...(study?.scope?.studyArea?.sites || []).map((x) => ({ id: x, label: `USGS ${x}` })),
  ];
  const placeLabel = (id: string) => scopePlaces.find((p) => p.id === id)?.label || id;
  const togglePlace = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const placeChips = (value: string[], onToggle: (id: string) => void) => (
    <div className="flex flex-wrap gap-1.5">
      {scopePlaces.map((p) => (
        <button key={p.id} type="button" disabled={!!busy} onClick={() => onToggle(p.id)} aria-pressed={value.includes(p.id)}
          className={`rounded-md border px-2 py-0.5 text-xs disabled:opacity-50 ${value.includes(p.id) ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
          {p.label}
        </button>
      ))}
    </div>
  );
  const qStatus = (q: QuestionInfo) => (q.run?.status === 'running' ? 'running'
    : q.stages.results === 'done' ? 'done'
      : q.run && ['failed', 'interrupted'].includes(q.run.status) ? 'failed'
        : q.plan?.waitingOn?.length ? 'blocked' : 'todo');
  const qDetail = (q: QuestionInfo) => [
    q.places?.length ? q.places.map(placeLabel).join(', ') : scopePlaces.length > 1 ? 'all places' : null,
    q.period?.start ? `${q.period.start} – ${q.period.end || 'present'}` : null,
    !q.plan ? 'no plan yet' : q.plan.waitingOn.length ? `uses ${q.plan.waitingOn.map((x) => x.toUpperCase()).join(', ')} results` : `plan ${q.plan.status.replace(/_/g, ' ')}`,
    q.run ? `run ${q.run.status}` : null,
    q.tokens > 0 ? `${Math.round(q.tokens / 1000)}K tokens` : null,
  ].filter(Boolean).join(' · ');

  const QuestionsList = many ? (
    <div className="space-y-1.5">
      <div className="hc-caps text-[12px] text-muted-foreground">Questions</div>
      <ul className="divide-y divide-border border-y border-border">
        {questions.map((q) => {
          const on = q.id === selected;
          return (
            <li key={q.id}>
              <button onClick={() => selectQuestion(q.id)} aria-current={on ? 'true' : undefined}
                className={`flex w-full items-start gap-3 border-l-2 px-3 py-2 text-left ${on ? 'border-primary bg-background' : 'border-transparent hover:bg-muted/60'}`}>
                <span className={`hc-caps pt-0.5 text-[12px] font-semibold tabular-nums ${on ? 'text-primary' : 'text-muted-foreground'}`}>{q.id.toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${on ? 'font-medium text-foreground' : 'text-foreground/85'}`}>{q.text}</span>
                  <span className="block text-xs text-muted-foreground">{qDetail(q)}</span>
                </span>
                <StatusGlyph status={qStatus(q)} className="mt-0.5 h-4 w-4 shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  ) : null;

  const AddQuestionForm = adding ? (
    <div className="space-y-3 border border-border bg-background p-3">
      <label className="block space-y-1 text-sm"><span className="text-muted-foreground">{questions.length ? `Question ${questions.length + 1}` : 'Question'}</span>
        <textarea rows={2} className={field} value={newText} onChange={(e) => setNewText(e.target.value)}
          placeholder="e.g. Has the timing of the annual flood peak shifted since 1980?" />
      </label>
      {scopePlaces.length > 1 && (
        <div className="space-y-1.5 text-sm">
          <span className="text-muted-foreground">Places it uses (none chosen: all of the study's places)</span>
          {placeChips(newPlaces, (id) => setNewPlaces((x) => togglePlace(x, id)))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">It gets its own plan, runs and results; the manuscript reports it in its own Results subsection.</p>
      <div className="flex gap-2">
        <button disabled={!!busy || !newText.trim()} onClick={addQuestion} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {busy === 'question' ? 'Adding…' : 'Add question'}
        </button>
        <button onClick={() => setAdding(false)} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted">Cancel</button>
      </div>
    </div>
  ) : null;

  const QuestionPlaces = selectedQ && scopePlaces.length > 1 ? (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        Places {many ? `${selectedQ.id.toUpperCase()} uses` : 'this question uses'}{selectedQ.places?.length ? '' : ' (none chosen: all of them)'}. Rebuild the plan after changing them.
      </p>
      {placeChips(selectedQ.places || [], (id) => setPlaces(togglePlace(selectedQ.places || [], id)))}
    </div>
  ) : null;

  const ScopePane = (
    <div className="grid grid-cols-1 gap-5 cq-lg:grid-cols-5">
      <div className="cq-lg:col-span-3"><div className="h-[22rem] overflow-hidden border border-border">
        <MapContainer center={[d.lat ?? 37, d.lon ?? -95]} zoom={d.lat != null ? 8 : 4} className="h-full w-full" scrollWheelZoom doubleClickZoom={false}>
          <OpenFreeMapLayer />
          <FitTo area={study?.scope?.studyArea} />
          {d.type === 'bbox'
            ? <RegionDraw onBox={(bbox) => setArea({ bbox, lat: undefined, lon: undefined })} />
            : <MapClick onPick={(lat, lon) => { if (d.type !== 'bbox') setArea({ type: 'point', lat, lon, site: undefined, name: undefined, areaKm2: undefined }); }} />}
          {d.lat != null && d.lon != null && <CircleMarker center={[d.lat, d.lon]} radius={8} pathOptions={{ color: '#0369a1', fillColor: '#0284c7', fillOpacity: 0.6, weight: 2 }} />}
          {d.bbox && <Rectangle bounds={[[d.bbox.south, d.bbox.west], [d.bbox.north, d.bbox.east]]} pathOptions={{ color: '#0369a1', weight: 2, fillOpacity: 0.08 }} />}
        </MapContainer></div>
        <p className="mt-1.5 text-[12px] text-muted-foreground">
          {d.type === 'bbox' ? 'Zoom with the wheel or the + and − buttons, then click one corner of the region and the opposite corner (Esc cancels). Its edges fill in on the right, where they can also be typed.'
            : area?.lat != null ? 'The dot is the study point entered on the right or clicked on the map. Zoom with the wheel or the + and − buttons.'
              : 'Choose a point or a region on the right, zooming with the wheel or the + and − buttons; it is drawn here and used to pick data.'}
        </p>
      </div>
      <div className="flex flex-col gap-4 cq-lg:col-span-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
          {[['point', 'Point'], ['bbox', 'Region']].map(([k, label]) => {
            // A study scoped to a gauge earlier shows as its point.
            const on = k === 'point' ? d.type === 'point' || d.type === 'gage' : d.type === k;
            return <button key={k} onClick={() => setArea({ type: k })} className={`rounded-md px-2 py-1.5 ${on ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>;
          })}
        </div>
        {(d.type === 'point' || d.type === 'gage') && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label className="space-y-1"><span className="text-muted-foreground">Latitude</span><input className={field} type="number" value={d.lat ?? ''} onChange={(e) => setArea({ type: 'point', site: undefined, lat: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
            <label className="space-y-1"><span className="text-muted-foreground">Longitude</span><input className={field} type="number" value={d.lon ?? ''} onChange={(e) => setArea({ type: 'point', site: undefined, lon: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
            <p className="col-span-2 text-xs text-muted-foreground">Or click the map.</p>
          </div>
        )}
        {d.type === 'bbox' && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            {(['north', 'south', 'west', 'east'] as const).map((k) => (
              <label key={k} className="space-y-1"><span className="capitalize text-muted-foreground">{k}</span>
                <input className={field} type="number" value={d.bbox?.[k] ?? ''} onChange={(e) => setArea({ bbox: { west: 0, south: 0, east: 0, north: 0, ...(d.bbox || {}), [k]: Number(e.target.value) } })} />
              </label>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="space-y-1"><span className="text-muted-foreground">Start</span><input className={field} type="date" value={draft.period?.start || ''} onChange={(e) => setPeriod({ start: e.target.value })} /></label>
          <label className="space-y-1"><span className="text-muted-foreground">End</span><input className={field} type="date" value={draft.period?.end || ''} onChange={(e) => setPeriod({ end: e.target.value })} /></label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-muted-foreground">Units in figures and tables</span>
          <select className={field} value={draft.units || ''} onChange={(e) => setDraft((x) => ({ ...x, units: (e.target.value || null) as Scope['units'] }))}>
            <option value="">By location ({(study?.scope?.unitsUsed || 'si') === 'us' ? 'US customary' : 'SI'} here)</option>
            <option value="si">SI (m, m³/s, mm)</option>
            <option value="us">US customary (ft, ft³/s, in)</option>
          </select>
        </label>
        {area?.name && (
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <div className="font-medium text-foreground">{area.name}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {[area.site && `USGS ${area.site}`, area.lat != null && `${area.lat.toFixed(4)}, ${area.lon?.toFixed(4)}`, area.areaKm2 && `${area.areaKm2.toLocaleString()} km²`].filter(Boolean).join(' · ')}
            </div>
          </div>
        )}
        <div className="mt-auto flex gap-2">
          <button disabled={!!busy} onClick={() => saveScope()} className="rounded-md border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">Save</button>
          <button disabled={!!busy || !d.type} onClick={() => saveScope(true)} className="flex-1 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            {busy === 'scope' ? (autoPlan ? 'Confirming and building the plan…' : 'Saving…') : study?.scope?.confirmed ? 'Update and keep confirmed' : autoPlan ? 'Confirm scope and build plan' : 'Confirm scope'}
          </button>
        </div>
      </div>
    </div>
  );

  const PlanControls = (
    <div className="flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Kind of analysis" className="flex rounded-md border border-border p-0.5 text-xs">
        {([['recipe', 'Ready-made'], ['graph', 'Method graph']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={pickMode === k} onClick={() => { if (pickMode !== k) { setPickMode(k); setRecipeId(''); } }}
            className={`rounded px-2 py-1 ${pickMode === k ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </div>
      {pickMode === 'recipe' ? (
        <select aria-label="Ready-made analysis" className="w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-xs cq-sm:w-auto cq-sm:max-w-[18rem]" value={recipeId} onChange={(e) => setRecipeId(e.target.value)}>
          <option value="">Choose an analysis…</option>
          {recipes.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
      ) : (
        <>
          <select aria-label="Domain" className="w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-xs cq-sm:w-auto cq-sm:max-w-[12rem]" value={pickDomain} onChange={(e) => { setPickDomain(e.target.value); setRecipeId(''); }}>
            <option value="">Choose a domain…</option>
            {graphDomains.map((d) => <option key={d.id} value={d.id}>{d.label.split(':')[0]} ({d.capabilities.length})</option>)}
          </select>
          <select aria-label="Method" disabled={!pickDomain} className="w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-50 cq-sm:w-auto cq-sm:max-w-[18rem]" value={recipeId} onChange={(e) => setRecipeId(e.target.value)}>
            <option value="">{pickDomain ? 'Choose a method…' : 'Domain first'}</option>
            {(graphDomains.find((d) => d.id === pickDomain)?.capabilities || []).map((c) => <option key={c.id} value={`cap:${c.id}`}>{c.label}</option>)}
          </select>
        </>
      )}
      {goalCapability && (
        <input value={goalVars} onChange={(e) => setGoalVars(e.target.value)} placeholder="variables, e.g. discharge"
          title="Variables the goal is about (needed for general methods such as trend tests)"
          className="w-40 rounded-md border border-border bg-background px-2 py-1.5 text-xs" />
      )}
      <button disabled={!!busy || !recipeId} onClick={() => buildPlan()} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-50">
        {busy === 'plan' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{study?.plan ? 'Rebuild plan' : 'Build plan'}
      </button>
      <button disabled={!!busy || study?.plan?.status !== 'ready' || running} onClick={runPlan} className="flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
        {busy === 'run' || running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}{running ? 'Running…' : study?.latestRun ? 'Run again' : 'Run plan'}
      </button>
    </div>
  );

  // A workflow without a ready-made plan: the agent composes it from the workflow card.
  const workflowAsk = study?.workflow && !study.workflow.recipe && !study?.plan && (!many || selected === 'q1') && next?.stage === 'analysis' && next.prompt ? next.prompt : null;
  const noPlan = (
    <Empty>
      {!study?.scope?.confirmed ? 'Confirm the scope first; the plan uses it to choose data and check coverage.'
        : workflowAsk ? (
          <div className="space-y-3">
            <p>The {study!.workflow!.title} workflow has no ready-made plan. The agent composes one from the method graph, using the workflow's description, datasets and outputs. You can also choose an analysis above.</p>
            <button onClick={() => askAgent(workflowAsk)} className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              <MessageSquare className="h-4 w-4" />Ask the agent to plan it
            </button>
          </div>
        ) : 'Choose an analysis above and build the plan, or ask the agent to propose one.'}
    </Empty>
  );

  // Fan-out instances (same baseId) render as one card with per-instance status.
  const grouped = (list: PlanStep[]) => {
    const groups: { base: string; items: PlanStep[] }[] = [];
    for (const st of list) {
      const b = st.baseId || st.id;
      const g = groups.find((x) => x.base === b);
      if (g) g.items.push(st); else groups.push({ base: b, items: [st] });
    }
    return groups.map((g) => (
      <StepCard key={g.base} step={g.items[0]} task={taskFor[g.items[0].id]} busy={!!busy} onUse={pickOption} onAsk={askAgent}
        instances={g.items.length > 1 ? g.items.map((st) => ({ step: st, task: taskFor[st.id] })) : undefined} />
    ));
  };

  const DataPane = (
    <Panel title="Data retrieval" action={PlanControls}>
      {!study?.plan ? noPlan : dataSteps.length ? <div className="space-y-3">{grouped(dataSteps)}</div>
        : <Empty>This plan uses only data already in the project.</Empty>}
    </Panel>
  );

  const DatasetsPanel = study?.datasets?.length ? (
    <Panel title="Registered datasets" action={<span className="text-xs text-muted-foreground">Used in place; never copied</span>}>
      <ul className="divide-y divide-border">
        {study.datasets.map((d) => (
          <li key={d.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
            <span className="font-mono text-foreground">{d.id}</span>
            <span className="text-xs text-muted-foreground">{d.format} · {d.files} files{d.sizeGB != null ? ` · ${d.sizeGB} GB` : ''} · {d.variables.join(', ') || 'no variables mapped'} · {d.scope}</span>
          </li>
        ))}
      </ul>
    </Panel>
  ) : null;

  const holes = study?.plan?.holes || [];
  const HolesPanel = holes.length ? (
    <Panel title="Missing capabilities" action={<span className="text-xs text-muted-foreground">Induce from published code, or use an established package</span>}>
      <ul className="space-y-3">
        {holes.map((h) => (
          <li key={h.capability} className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/30">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-foreground">{h.purpose || h.capability}</span>
              <span className="font-mono text-xs text-muted-foreground">{h.capability}</span>
            </div>
            {h.candidates.length ? (
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {h.candidates.map((c) => <li key={c.function}><span className="font-mono text-foreground">{c.function}</span> · {c.source}{c.doc ? ` — ${c.doc}` : ''}</li>)}
              </ul>
            ) : <p className="mt-1 text-xs text-muted-foreground">No candidate in registered sources yet.</p>}
            <button onClick={() => askAgent(`Plan step '${h.step}' needs capability ${h.capability}. ${h.candidates.length ? `Candidates: ${h.candidates.map((c) => `${c.source} ${c.function}`).join('; ')}. Induce a skill from the best one` : 'Find the method in the code repository I point you to (register_source) and induce a skill'} (inspect_source, register_skills), validate it against published values if available, then re-plan. Stay within the induction budget.`)}
              className="mt-2 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"><MessageSquare className="h-3.5 w-3.5" />Ask the agent to induce it</button>
          </li>
        ))}
      </ul>
    </Panel>
  ) : null;

  const induced = study?.inducedSkills || [];
  const InducedPanel = induced.length ? (
    <Panel title="Skills grown for this study">
      <ul className="divide-y divide-border">
        {induced.map((k) => (
          <li key={k.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-foreground">{k.id}</span>
              <Badge tone={k.status === 'validated' ? 'good' : 'warn'}>{k.status}</Badge>
              <span className="text-xs text-muted-foreground">{k.scope} · {k.capabilities.join(', ')}</span>
            </div>
            {k.source && <div className="mt-0.5 text-xs text-muted-foreground">{k.source.function} · {k.source.repo || k.source.path}{k.source.commit ? ` @ ${String(k.source.commit).slice(0, 10)}` : ''}</div>}
            {k.validation && <div className="text-xs text-muted-foreground">Validation: {k.validation.result} ({k.validation.value})</div>}
          </li>
        ))}
      </ul>
    </Panel>
  ) : null;

  const AnalysisPane = (
    <div className="space-y-5">
      {HolesPanel}
      {steps.length > 1 && (
        <Panel title="How this plan connects">
          <p className="mb-2 text-xs text-muted-foreground">Each box is a step HydroClaw runs, placed in the first wave its inputs allow: data first, then looks at the data, transforms, methods, assumption checks and figures. Click a box for where it comes from: its data, method, references, checks and connections.</p>
          <PlanGraph steps={steps} schedule={study?.plan?.schedule} selected={planPick} onSelect={(id) => setPlanPick(id === planPick ? null : id)}
            run={study?.latestRun} nextRun={study?.nextRun} />
          {(() => {
            const picked = steps.find((s) => s.id === planPick);
            return picked ? <StepProvenance step={picked} steps={steps} task={taskFor[picked.id]} projectPath={projectPath}
              onSelect={setPlanPick} onClose={() => setPlanPick(null)} /> : null;
          })()}
        </Panel>
      )}
      <Panel title={study?.plan ? `${many && selected ? `${selected.toUpperCase()} · ` : ''}${study.plan.title}` : 'Analysis plan'} action={PlanControls}>
        {QuestionPlaces && <div className="mb-4">{QuestionPlaces}</div>}
        {!study?.plan ? noPlan : (
          <div className="space-y-3">
            {study.plan.waitingOn?.length ? <p className="text-sm text-amber-700 dark:text-amber-300">Uses the results of {study.plan.waitingOn.map((x) => x.toUpperCase()).join(', ')}: run {study.plan.waitingOn.length > 1 ? 'those questions' : 'it'} first, then rebuild this plan.</p> : null}
            {study.plan.missingScope.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Needs from the scope: {study.plan.missingScope.join(', ')}</p>}
            {grouped(analysisSteps)}
            {study.plan.warnings.map((w) => <p key={w} className="text-xs text-muted-foreground">{w}</p>)}
          </div>
        )}
      </Panel>
      {InducedPanel}
      {study?.decisions?.some((x) => !many || !x.question || x.question === selected) ? (
        <Panel title="Decisions">
          <ul className="space-y-3">{study.decisions.filter((x) => !many || !x.question || x.question === selected).reverse().map((x, i) => (
            <li key={i} className="text-sm"><div className="text-foreground">{x.what}</div>{x.why && <div className="text-xs text-muted-foreground">{x.why}</div>}</li>
          ))}</ul>
        </Panel>
      ) : null}
    </div>
  );

  const resultTasks = (study?.latestRun?.tasks || []).filter((t) => t.keyResults?.length && !isFetch(t.capability));
  const passed = (study?.checks || []).filter((c) => c.passed).length;
  const ResultsPane = (
    <div className="space-y-5">
      {!study?.latestRun && !study?.figures?.length ? <Empty>No results yet. Run the plan to produce them.</Empty> : (
        <>
          {resultTasks.length > 0 && (
            <div className="grid gap-4 cq-md:grid-cols-2">
              {resultTasks.map((t) => (
                <Panel key={t.id} title={t.purpose || t.id}>
                  <div className="grid grid-cols-2 gap-4 cq-sm:grid-cols-3">
                    {t.keyResults.map((k) => (
                      <div key={k.label}>
                        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{k.label}</div>
                        <div className="mt-0.5 text-lg font-semibold leading-tight text-foreground">{k.value}</div>
                        {k.detail && <div className="mt-0.5 text-xs text-muted-foreground">{k.detail}</div>}
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                    <RuntimeChip runtime={t.runtime} /><span className="font-mono">{t.skill}</span>
                    {t.provenanceFile && <span className="truncate">· {t.provenanceFile}</span>}
                  </div>
                </Panel>
              ))}
            </div>
          )}
          {study.figures.length > 0 && (
            <Panel title="Figures">
              <div className="grid gap-4 cq-md:grid-cols-2">
                {study.figures.slice(0, 8).map((f) => (
                  <div key={f.path} className="group overflow-hidden rounded-lg border border-border bg-background">
                    <a href={fileUrl(f.path)} target="_blank" rel="noreferrer">
                      <img src={fileUrl(f.path)} alt={f.path} className="h-56 w-full bg-white object-contain" />
                    </a>
                    <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                      <span className="truncate group-hover:text-foreground">{f.path}</span>
                      {f.data && (
                        <button type="button" onClick={() => setFigureView({ path: f.path, data: f.data as string })}
                          className="ml-auto shrink-0 rounded border border-border px-2 py-0.5 text-foreground hover:bg-accent">Interactive</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {figureView && (
            <FigureViewer dataUrl={fileUrl(figureView.data)} imageUrl={fileUrl(figureView.path)} title={figureView.path}
              onClose={() => setFigureView(null)} onUpdated={() => { load(); }} />
          )}
          <Panel title="Quality checks" action={<span className="text-xs text-muted-foreground">{passed} of {study.checks.length} met</span>}>
            {study.checks.length ? (
              <ul className="grid gap-x-6 gap-y-1.5 cq-sm:grid-cols-2">
                {study.checks.map((c) => (
                  <li key={`${c.step}-${c.check}`} className="flex items-center gap-2 text-sm">
                    <StatusGlyph status={c.passed ? 'done' : 'attention'} className="h-4 w-4 shrink-0" />
                    <span className="text-foreground">{c.check.replace(/_/g, ' ')}</span>
                    <span className="text-xs text-muted-foreground">· {c.step}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No checks were defined for these steps.</p>}
          </Panel>
          {figureSteps.some((s) => s.status !== 'ready') && (
            <p className="text-xs text-muted-foreground">{figureSteps.filter((s) => s.status !== 'ready').map((s) => `${s.purpose || s.label}: ${s.skipReason || s.status}`).join(' · ')}</p>
          )}
        </>
      )}
    </div>
  );

  const ms = study?.manuscript;
  const msSteps = [
    { label: 'Assembled from the run records', done: !!ms?.hasQmd, detail: 'Study area, data, methods with citations, result tables, figures, availability statements' },
    { label: 'Narrative sections written', done: !!ms?.hasQmd && !ms.openSlots.length && !ms.staleSlots?.length, detail: ms?.openSlots.length ? `Open: ${ms.openSlots.join(', ')}` : ms?.staleSlots?.length ? `Written before the latest results: ${ms.staleSlots.join(', ')}` : 'Abstract, introduction, discussion, conclusions' },
    { label: 'Reviewed against the evidence', done: !!study?.review?.overallReady, detail: study?.review ? (study.review.overallReady ? 'Ready' : `${study.review.issues} issue(s) to address`) : 'hydro-paper-reviewer checks every claim against the run records' },
  ];
  const ManuscriptPane = (
    <div className="grid grid-cols-1 gap-5 cq-lg:grid-cols-5">
      <Panel title="Progress" className="cq-lg:col-span-3" action={
        <button disabled={!!busy || !study?.runs.some((r) => r.ok)} onClick={assemble} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-50">
          {busy === 'manuscript' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}{ms ? 'Re-assemble' : 'Assemble'}
        </button>}>
        <ol className="space-y-4">
          {msSteps.map((s, i) => (
            <li key={s.label} className="flex gap-3">
              <StatusGlyph status={s.done ? 'done' : i === msSteps.findIndex((x) => !x.done) ? 'attention' : 'todo'} className="mt-0.5 h-5 w-5 shrink-0" />
              <div><div className="text-sm font-medium text-foreground">{s.label}</div><div className="text-xs text-muted-foreground">{s.detail}</div></div>
            </li>
          ))}
        </ol>
        {ms?.openSlots.length ? (
          <p className="mt-5 text-xs text-muted-foreground">Write the open sections one at a time below: draft one with the agent, read it, leave notes or edit it, then move to the next.</p>
        ) : null}
      </Panel>
      <Panel title="Files" className="cq-lg:col-span-2">
        {ms ? (
          <ul className="space-y-1.5 text-sm">
            {ms.files.filter((f) => !f.startsWith('.')).map((f) => (
              <li key={f}><a className="flex items-center gap-2 text-foreground hover:underline" href={fileUrl(`${ms.dir}/${f}`)} target="_blank" rel="noreferrer"><FileText className="h-4 w-4 text-muted-foreground" />{f}</a></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Nothing yet. Assembling writes Reporting/paper/manuscript.qmd (plus .docx and .tex).</p>}
      </Panel>
    </div>
  );

  const panes: Record<StageId, React.ReactNode> = {
    scope: ScopePane, data: <div className="space-y-5">{DatasetsPanel}{DataPane}</div>, analysis: AnalysisPane, results: ResultsPane,
    manuscript: (
      <div className="space-y-5">
        {ManuscriptPane}
        {ms?.hasQmd && <Panel title="Write and review"><ManuscriptWorkspace projectPath={projectPath} askAgent={askAgent} fileUrl={fileUrl} /></Panel>}
      </div>
    ),
  };
  const stageMeta = (id: StageId) => study?.stages?.[id]?.status || 'todo';

  return (
    <div className="h-full overflow-y-auto bg-muted/20">
      <div className="mx-auto max-w-6xl space-y-5 px-6 py-5">
        {/* Header */}
        <header className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <p className="hc-caps text-[13px] text-muted-foreground">{many ? `Study · ${questions.length} questions` : study?.plan?.recipe?.title || study?.workflow?.title || 'Study'}</p>
              <h1 className="text-[21px] font-medium leading-snug text-foreground">{many ? study?.title || study?.workflow?.title || (project as any).displayName || project.name : study?.question || study?.workflow?.description || (project as any).displayName || project.name}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-sm text-muted-foreground">
                <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4" />{area?.name || (area?.site ? `USGS ${area.site}` : area?.lat != null ? `${area.lat.toFixed(3)}, ${area.lon?.toFixed(3)}` : 'No study area yet')}</span>
                {period?.start && <span className="flex items-center gap-1.5"><Calendar className="h-4 w-4" />{period.start} – {period.end || 'present'}</span>}
                {area?.areaKm2 ? <span className="flex items-center gap-1.5"><Ruler className="h-4 w-4" />{area.areaKm2.toLocaleString()} km²</span> : null}
              </div>
            </div>
            <div className="flex items-center gap-4">
              {!adding && (
                <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><Plus className="h-3.5 w-3.5" />Add question</button>
              )}
              <button onClick={() => load()} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
            </div>
          </div>
          {QuestionsList}
          {AddQuestionForm}

          {next && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-primary py-1 pl-4">
              <div className="flex items-center gap-3">
                <ArrowRight className="h-5 w-5 shrink-0 text-primary" />
                <div><div className="hc-caps text-[12px] font-semibold text-primary">Next</div><div className="text-sm font-medium text-foreground">{next.text}</div></div>
              </div>
              <div className="flex gap-2">
                {primaryAction && (
                  <button disabled={!!busy || primaryAction.disabled} onClick={primaryAction.run} className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : primaryAction.label}
                  </button>
                )}
                {next.prompt && (
                  <button onClick={() => askAgent(next.prompt!)} className={primaryAction ? 'flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-sm hover:bg-muted' : 'flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90'}>
                    <MessageSquare className="h-4 w-4" />Ask the agent
                  </button>
                )}
              </div>
            </div>
          )}
          {study?.usage && study.usage.total > 0 && (
            <div className="space-y-1.5" title={`${Object.entries(study.usage.byStage).filter(([, v]) => v.weighted > 0).map(([k, v]) => `${k}: ${v.weighted.toLocaleString()}`).join('\n')}\nExpected cost: ${(study.usage.budget.estimate ?? study.usage.budget.total).toLocaleString()} (${study.usage.budget.source})\nHard cap: ${(study.usage.budget.hardCap ?? study.usage.budget.total).toLocaleString()}`}>
              <div className="flex items-baseline justify-between text-xs text-muted-foreground">
                <span>
                  {/* The expected cost comes from the plans; near it a turn pauses, and the next message continues it. */}
                  Agent tokens used on this study: {study.usage.total.toLocaleString()} of an expected {(study.usage.budget.estimate ?? study.usage.budget.total).toLocaleString()}
                  {study.usage.paused && <span className="ml-2 text-amber-700 dark:text-amber-400">Paused at the expected cost: send the agent any message to continue.</span>}
                </span>
                <span>{Object.entries(study.usage.byStage).filter(([, v]) => v.weighted > 0).map(([k, v]) => `${k === 'other' ? 'not tied to a stage' : k} ${Math.round(v.weighted / 1000)}K`).join(' · ')}</span>
              </div>
              {study.usage.compression && study.usage.compression.tokensSaved > 0 && (
                <div className="text-xs text-muted-foreground" title="Headroom compresses what the agents send to their models and HydroClaw's own tool results. The tokens above are what the models counted after compression.">
                  Saved by Headroom: {study.usage.compression.tokensSaved.toLocaleString()} tokens ({study.usage.compression.percent}% of what the agents would have sent)
                </div>
              )}
              <div className="h-1 overflow-hidden bg-muted">
                {/* Against the expected cost: past it the bar stays full and amber; red only near the hard cap. */}
                <div className={`h-full ${study.usage.budget.hardCap && study.usage.total > 0.8 * study.usage.budget.hardCap ? 'bg-red-500' : study.usage.total > (study.usage.budget.estimate ?? study.usage.budget.total) ? 'bg-amber-500' : 'bg-primary'}`}
                  style={{ width: `${Math.min(100, (100 * study.usage.total) / (study.usage.budget.estimate ?? study.usage.budget.total))}%` }} />
              </div>
            </div>
          )}
          {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</div>}
        </header>

        {/* Stage rail: five columns from 768 px, a sideways-scrolling row below. */}
        <nav className="scrollbar-hide flex overflow-x-auto border-y border-border cq-md:grid cq-md:grid-cols-5" aria-label="Study stages">
          {STAGES.map((s, i) => {
            const st = stageMeta(s.id);
            const on = active === s.id;
            return (
              <button key={s.id} onClick={() => setStage(s.id)} aria-current={on ? 'step' : undefined}
                className={`-mb-px flex shrink-0 items-start gap-2 border-b-2 px-2.5 py-2.5 text-left cq-md:shrink cq-md:gap-2.5 cq-md:px-1 ${on ? 'border-primary' : 'border-transparent hover:border-border'}`}>
                <span className="hc-caps pt-px text-[12px] tabular-nums text-muted-foreground">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className={`hc-caps text-[13px] ${on ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{s.label}</div>
                  <div className="hidden truncate text-[11.5px] text-muted-foreground cq-md:block">{s.blurb}</div>
                </div>
                <StatusGlyph status={st} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              </button>
            );
          })}
        </nav>

        {panes[active]}
      </div>
    </div>
  );
};

export default StudyView;
