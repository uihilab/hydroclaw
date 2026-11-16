import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import OpenFreeMapLayer from '../maps/OpenFreeMapLayer';
import { api, authenticatedFetch } from '../../utils/api';
import type { Project } from '../../types/app';
import { PlusIcon, StudyIcon } from '../icons/HydroIcons';
import { formatBytes } from '../../utils/bytes';
import { StudyNameInput } from './StudyName';

// Home: every study on a map (each dot is a study's site, from its confirmed
// scope), a table of studies with their stage and next step, and the two ways
// to start one (a new study, or a workflow). Below 1024 px the page scrolls as
// one column: how to start, the map, then the studies.

type StageState = { status: string };
type StudySummary = {
  area?: { name?: string; site?: string; lat?: number; lon?: number; type?: string; areaKm2?: number } | null;
  stages?: Record<string, StageState>;
  next?: { stage?: string; text?: string } | null;
  plan?: string | null;
};

const STAGES = ['scope', 'data', 'analysis', 'results', 'manuscript'];
const MAP_HEIGHT_KEY = 'hydroclaw.homeMapHeight';
const TAB_KEY = 'hydroclaw.homeTab';

type ExampleInstance = {
  id: string; instance: string; points: [number, number][]; hidden: boolean;
  copy: { path: string; stale: boolean; kept: boolean } | null;
};
type Example = { name: string; title: string; description: string; instances: ExampleInstance[] };
const folderOf = (p: Project) => (p.fullPath || p.path || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
const exampleFolder = (name: string, instance: string) => `Example-${name}${instance ? `-${instance}` : ''}`;

function savedMapHeight(): number | null {
  try {
    const v = Number(localStorage.getItem(MAP_HEIGHT_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

// Leaflet measures its container once; redraw the tiles when the map is resized.
function FollowSize() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

function FitStudies({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 8);
    else if (points.length > 1) map.fitBounds(points, { padding: [40, 40], maxZoom: 9 });
  }, [map, points]);
  return null;
}

export default function StudiesHome({ projects, onOpenStudy, onNewStudy, onDeleted, workflows }: {
  projects: Project[];
  onOpenStudy: (project: Project) => void;
  onNewStudy: () => void;
  onDeleted: (projectName: string) => void;
  workflows: React.ReactNode;
}) {
  const [summaries, setSummaries] = useState<Record<string, StudySummary>>({});
  const [view, setView] = useState<'studies' | 'workflows'>('studies');
  const [hover, setHover] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // The delete confirmation offers to delete the study's downloaded data too (unchecked), naming its size.
  const [dataBytes, setDataBytes] = useState<number | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  useEffect(() => {
    setDataBytes(null);
    setDeleteData(false);
    const p = projects.find((x) => x.name === confirming);
    const where = p?.fullPath || p?.path;
    if (!where) return undefined;
    let live = true;
    authenticatedFetch(`/api/hydro-plan/downloads?projectPath=${encodeURIComponent(where)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setDataBytes(typeof d?.totalBytes === 'number' ? d.totalBytes : null); })
      .catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirming]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Two tabs: the user's own studies, and the worked examples shipped with HydroClaw (examples/).
  const [tab, setTabState] = useState<'studies' | 'examples'>(() => {
    try { return localStorage.getItem(TAB_KEY) === 'examples' ? 'examples' : 'studies'; } catch { return 'studies'; }
  });
  const setTab = (t: 'studies' | 'examples') => {
    setTabState(t);
    try { localStorage.setItem(TAB_KEY, t); } catch { /* not kept */ }
  };
  // Opening an example copies it into the workspace; the copy is listed under Examples (and replaced
  // when the shipped example changes) until the user keeps it as one of their studies.
  const [examples, setExamples] = useState<Example[]>([]);
  const [opening, setOpening] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const loadExamples = () => authenticatedFetch('/api/projects/examples').then((r) => (r.ok ? r.json() : { examples: [] }))
    .then((d) => setExamples(d.examples || [])).catch(() => setExamples([]));
  useEffect(() => { loadExamples(); }, []);
  const openExample = async (ex: Example, inst: ExampleInstance, update = false) => {
    setOpening(inst.id);
    try {
      const r = await authenticatedFetch('/api/projects/examples/open', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: ex.name, instance: inst.instance, update }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not open the example');
      if (d.replaced) setNotice(`Opened the current version of ${ex.title}. Your previous copy was moved to ${d.replaced}.`);
      await (window as any).refreshProjects?.();
      loadExamples();
      if (d.project) onOpenStudy(d.project);
    } catch (e: any) {
      setNotice(e.message || String(e));
    } finally {
      setOpening(null);
    }
  };
  const setExamplePref = async (ex: Example, inst: ExampleInstance, pref: { hidden?: boolean; kept?: boolean }) => {
    try {
      const r = await authenticatedFetch('/api/projects/examples/prefs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: ex.name, instance: inst.instance, ...pref }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not save the choice');
      if (pref.kept) setNotice(`${ex.title} is now one of your studies; it stays as it is when the example changes.`);
      await loadExamples();
    } catch (e: any) {
      setNotice(e.message || String(e));
    }
  };
  // Copies of examples not kept by the user are listed under Examples, not with the user's studies.
  const exampleCopies = useMemo(() => new Set(examples.flatMap((ex) => ex.instances
    .filter((i) => i.copy && !i.copy.kept).map((i) => exampleFolder(ex.name, i.instance)))), [examples]);
  const ownProjects = useMemo(() => projects.filter((p) => !exampleCopies.has(folderOf(p))), [projects, exampleCopies]);
  const exampleRows = useMemo(() => examples.flatMap((ex) => ex.instances.map((inst) => ({ ex, inst }))), [examples]);
  const visibleExamples = exampleRows.filter(({ inst }) => !inst.hidden);
  const hiddenExamples = exampleRows.filter(({ inst }) => inst.hidden);
  // The map's height when the user dragged its edge; null keeps the default layout.
  const [mapHeight, setMapHeight] = useState<number | null>(savedMapHeight);
  const mapBox = useRef<HTMLDivElement>(null);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = mapBox.current;
    if (!box) return;
    const y0 = e.clientY;
    const h0 = box.getBoundingClientRect().height;
    // Leave room for a few rows of the table under it.
    const room = box.parentElement && window.innerWidth >= 1024 ? box.parentElement.clientHeight - 120 : window.innerHeight - 80;
    let h = h0;
    const move = (ev: PointerEvent) => {
      h = Math.round(Math.min(Math.max(h0 + ev.clientY - y0, 160), Math.max(room, 200)));
      setMapHeight(h);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      try { localStorage.setItem(MAP_HEIGHT_KEY, String(h)); } catch { /* not kept */ }
    };
    document.body.style.cursor = 'row-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const resetHeight = () => {
    setMapHeight(null);
    try { localStorage.removeItem(MAP_HEIGHT_KEY); } catch { /* nothing kept */ }
  };

  // The server moves the folder to <workspace>/.deleted when it is inside the
  // HydroClaw workspace; a study added from elsewhere is only removed from the list.
  const remove = async (p: Project) => {
    setConfirming(null);
    try {
      const r = await api.deleteProject(p.name, true, deleteData && !!dataBytes);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setNotice(body.error || `Could not delete ${p.displayName}.`); return; }
      setNotice(body.movedTo ? `Deleted ${p.displayName}. Its folder was moved to ${body.movedTo}; move it back to restore the study.` : `Removed ${p.displayName} from HydroClaw. Its folder was kept: ${body.path || p.fullPath}`);
      onDeleted(p.name);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  useEffect(() => {
    let alive = true;
    Promise.all(projects.map(async (p) => {
      try {
        const r = await authenticatedFetch(`/api/hydro-plan/study?projectPath=${encodeURIComponent(p.fullPath || p.path || '')}`);
        const s = r.ok ? await r.json() : null;
        return [p.name, { area: s?.scope?.studyArea || null, stages: s?.stages, next: s?.nextAction, plan: s?.plan?.title || null }] as const;
      } catch {
        return [p.name, {}] as const;
      }
    })).then((rows) => { if (alive) setSummaries(Object.fromEntries(rows)); });
    return () => { alive = false; };
  }, [projects]);

  const located = useMemo(() => ownProjects
    .map((p) => ({ p, a: summaries[p.name]?.area }))
    .filter((x): x is { p: Project; a: NonNullable<StudySummary['area']> } => x.a?.lat != null && x.a?.lon != null), [ownProjects, summaries]);
  const examplePoints = useMemo(() => visibleExamples.flatMap(({ ex, inst }) => inst.points.map((pt, k) => ({ ex, inst, pt, k }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [examples]);
  const points = useMemo(() => (tab === 'examples'
    ? examplePoints.map(({ pt }) => pt)
    : located.map(({ a }) => [a.lat!, a.lon!] as [number, number])), [tab, located, examplePoints]);

  if (view === 'workflows') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-baseline gap-6 border-b border-border px-4 py-3 md:px-6">
          <button className="hc-caps hc-link text-[13px]" onClick={() => setView('studies')}>Studies</button>
          <span className="hc-caps text-[13px] font-semibold">Start from a workflow</span>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">{workflows}</div>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-1 content-start gap-5 overflow-y-auto px-4 pb-5 pt-4 md:px-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:content-stretch lg:gap-x-10 lg:gap-y-0 lg:overflow-hidden">
      <main className="flex flex-col lg:min-h-0">
        <div role="tablist" aria-label="Studies and examples" className="hc-caps mb-3 flex items-baseline gap-6 border-b border-border text-[13px]">
          {([['studies', `Your studies (${ownProjects.length})`], ['examples', `Examples (${visibleExamples.length})`]] as const).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`-mb-px border-b-2 pb-2 ${tab === t ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {label}
            </button>
          ))}
        </div>
        <div ref={mapBox} style={mapHeight ? { height: mapHeight } : undefined}
          className={`relative isolate flex-none border border-border ${mapHeight ? '' : 'h-60 sm:h-72 lg:h-auto lg:min-h-[18rem] lg:flex-[3]'}`}>
          <MapContainer center={[37, -95]} zoom={4} className="h-full w-full" scrollWheelZoom zoomControl={false}>
            <OpenFreeMapLayer />
            <FollowSize />
            <FitStudies points={points} />
            {tab === 'studies' && located.map(({ p, a }) => (
              <CircleMarker key={p.name} center={[a.lat!, a.lon!]} radius={hover === p.name ? 9 : 7}
                pathOptions={{ color: '#ffffff', weight: 2, fillColor: 'hsl(203, 68%, 32%)', fillOpacity: 0.95 }}
                eventHandlers={{ click: () => onOpenStudy(p), mouseover: () => setHover(p.name), mouseout: () => setHover(null) }}>
                <Tooltip direction="right" offset={[8, 0]} permanent className="hc-map-label">{p.displayName}</Tooltip>
              </CircleMarker>
            ))}
            {tab === 'examples' && examplePoints.map(({ ex, inst, pt, k }) => (
              // Eleven names at their sites overlap, so an example's label shows only while it is hovered,
              // on the map or in the table below.
              <CircleMarker key={`${inst.id}:${k}:${hover === inst.id}`} center={pt} radius={hover === inst.id ? 9 : 7}
                pathOptions={{ color: 'hsl(203, 68%, 32%)', weight: 2.5, fillColor: hover === inst.id ? 'hsl(203, 68%, 32%)' : '#ffffff', fillOpacity: 0.95 }}
                eventHandlers={{ click: () => opening === null && openExample(ex, inst), mouseover: () => setHover(inst.id), mouseout: () => setHover(null) }}>
                {hover === inst.id && k === 0 && <Tooltip direction="right" offset={[8, 0]} permanent className="hc-map-label">{ex.title}{inst.instance ? ` · ${inst.instance}` : ''}</Tooltip>}
              </CircleMarker>
            ))}
          </MapContainer>
          <div className="pointer-events-none absolute left-2 top-2 z-[400] max-w-[15rem] bg-background/90 px-2.5 py-1.5 text-[12px] text-muted-foreground sm:left-3 sm:top-3 sm:max-w-[22rem]">
            {tab === 'studies' ? (
              <>
                <div className="hc-caps font-semibold text-foreground">Where your studies are</div>
                Each dot is one study, placed at the site set in its Scope stage
                {ownProjects.length > located.length && <> ({ownProjects.length - located.length} without a site yet)</>}.
              </>
            ) : (
              <>
                <div className="hc-caps font-semibold text-foreground">Worked examples</div>
                Finished studies shipped with HydroClaw, at their sites. Opening one copies it into your workspace; your copy is never replaced unless you choose Update copy.
              </>
            )}
          </div>
          <div role="separator" aria-orientation="horizontal" aria-label="Resize the map" title="Drag to resize the map; double-click to reset"
            onPointerDown={startResize} onDoubleClick={resetHeight}
            className="group absolute inset-x-0 -bottom-3 z-[1001] flex h-3 cursor-row-resize touch-none items-center justify-center">
            <span className="h-1 w-10 rounded-full bg-border group-hover:bg-primary" />
          </div>
        </div>

        <div className={`mt-5 lg:min-h-0 lg:overflow-y-auto ${mapHeight ? 'lg:flex-1' : 'lg:flex-[2]'}`}>
          {notice && (
            <div className="mb-2 flex items-start justify-between gap-3 border-l-2 border-primary py-1 pl-3 text-[12.5px] text-foreground">
              <span>{notice}</span><button onClick={() => setNotice(null)} className="hc-link" aria-label="Dismiss">✕</button>
            </div>
          )}
          {tab === 'studies' && <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="hc-caps border-b border-border text-left text-[12px] text-muted-foreground">
                <th className="py-1.5 pr-4 font-normal">Study</th>
                <th className="hidden py-1.5 pr-4 font-normal sm:table-cell">Place</th>
                <th className="hidden py-1.5 pr-4 font-normal md:table-cell">Analysis</th>
                <th className="py-1.5 pr-4 font-normal">Stage</th>
                <th className="py-1.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {ownProjects.map((p) => {
                const s = summaries[p.name] || {};
                if (confirming === p.name) {
                  return (
                    <tr key={p.name} className="border-b border-border bg-destructive/5">
                      <td colSpan={5} className="border-l-2 border-l-destructive px-3 py-2.5 text-[13px]">
                        <div className="text-foreground">Delete <span className="font-semibold">{p.displayName}</span>? Its agent conversations are removed and its folder is moved to the .deleted folder of the HydroClaw workspace, where you can restore it or remove it for good.</div>
                        <div className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">{p.fullPath}</div>
                        {!!dataBytes && (
                          <label className="mt-2 flex items-center gap-1.5 text-[12.5px] text-foreground">
                            <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} className="h-3 w-3 accent-[hsl(var(--destructive))]" />
                            Also delete its downloaded data ({formatBytes(dataBytes)})
                          </label>
                        )}
                        <div className="hc-caps mt-2 flex gap-4 text-[12px]">
                          <button onClick={() => remove(p)} className="border border-destructive px-2.5 py-1 text-destructive hover:bg-destructive hover:text-destructive-foreground">Delete study</button>
                          <button onClick={() => setConfirming(null)} className="hc-link">Cancel</button>
                        </div>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={p.name} onClick={() => onOpenStudy(p)} onMouseEnter={() => setHover(p.name)} onMouseLeave={() => setHover(null)}
                    className={`group cursor-pointer border-b border-border/70 ${hover === p.name ? 'bg-accent/60' : ''}`}>
                    <td className="py-2 pr-4 font-medium text-foreground">
                      {renaming === p.name
                        ? <StudyNameInput project={p} className="w-full max-w-[18rem] text-sm font-medium" onDone={(err) => { setRenaming(null); if (err) setNotice(err); }} />
                        : p.displayName}
                    </td>
                    <td className="hidden py-2 pr-4 text-muted-foreground sm:table-cell">
                      <div className="max-w-[10rem] truncate lg:max-w-[18rem]" title={s.area?.name ? titleCase(s.area.name) : undefined}>
                        {s.area?.name ? titleCase(s.area.name) : <span className="opacity-60">not set</span>}
                        {s.area?.areaKm2 ? <span className="opacity-70"> · {Math.round(s.area.areaKm2).toLocaleString()} km²</span> : null}
                      </div>
                    </td>
                    <td className="hidden py-2 pr-4 text-muted-foreground md:table-cell">{s.plan || <span className="opacity-60">none yet</span>}</td>
                    <td className="py-2 pr-4">
                      <StageBar stages={s.stages} />
                      {s.next?.text && <div className="mt-1 max-w-[11rem] truncate text-[12px] text-muted-foreground sm:max-w-[16rem]">Next: {s.next.text}</div>}
                    </td>
                    <td className="whitespace-nowrap py-2 text-right">
                      <button onClick={(e) => { e.stopPropagation(); setNotice(null); setRenaming(p.name); }}
                        className="hc-caps hc-link mr-4 text-[12px] lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100" aria-label={`Rename ${p.displayName}`}>Rename</button>
                      <button onClick={(e) => { e.stopPropagation(); setNotice(null); setConfirming(p.name); }}
                        className="hc-caps hc-link text-[12px] lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100" aria-label={`Delete ${p.displayName}`}>Delete</button>
                    </td>
                  </tr>
                );
              })}
              {!ownProjects.length && (
                <tr><td colSpan={5} className="py-6 text-muted-foreground">No studies yet. Start one with New study or From a workflow, or open one of the Examples.</td></tr>
              )}
            </tbody>
          </table>}

          {tab === 'examples' && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="hc-caps border-b border-border text-left text-[12px] text-muted-foreground">
                  <th className="py-1.5 pr-4 font-normal">Example</th>
                  <th className="hidden py-1.5 pr-4 font-normal md:table-cell">What it shows</th>
                  <th className="py-1.5 pr-4 font-normal">Your copy</th>
                  <th className="py-1.5 font-normal" />
                </tr>
              </thead>
              <tbody>
                {(showHidden ? [...visibleExamples, ...hiddenExamples] : visibleExamples).map(({ ex, inst }) => (
                  <tr key={inst.id} onMouseEnter={() => setHover(inst.id)} onMouseLeave={() => setHover(null)}
                    className={`group border-b border-border/70 ${hover === inst.id ? 'bg-accent/60' : ''} ${inst.hidden ? 'opacity-60' : ''}`}>
                    <td className="py-2 pr-4 font-medium text-foreground">
                      <button className="text-left hover:underline" onClick={() => opening === null && openExample(ex, inst)}>
                        {ex.title}{inst.instance ? <span className="font-normal text-muted-foreground"> · {inst.instance}</span> : null}
                      </button>
                    </td>
                    <td className="hidden py-2 pr-4 text-muted-foreground md:table-cell">
                      <div className="max-w-[28rem] truncate xl:max-w-[40rem]" title={ex.description}>{ex.description}</div>
                    </td>
                    <td className="py-2 pr-4 text-[12.5px] text-muted-foreground">
                      {!inst.copy ? 'Not opened yet'
                        : inst.copy.kept ? 'Kept in your studies'
                          : inst.copy.stale ? 'From an older version of the example'
                            : 'Up to date'}
                    </td>
                    <td className="whitespace-nowrap py-2 text-right">
                      <button onClick={() => opening === null && openExample(ex, inst)} className="hc-caps hc-link mr-4 text-[12px]">
                        {opening === inst.id ? 'Opening…' : 'Open'}
                      </button>
                      {inst.copy && inst.copy.stale && !inst.copy.kept && (
                        <button onClick={() => opening === null && openExample(ex, inst, true)}
                          title="Replace your copy with the current version; your copy moves to the .deleted folder of the workspace"
                          className="hc-caps hc-link mr-4 text-[12px]">Update copy</button>
                      )}
                      {inst.copy && !inst.copy.kept && (
                        <button onClick={() => setExamplePref(ex, inst, { kept: true })} title="List the copy with your studies; it stays as it is when the example changes"
                          className="hc-caps hc-link mr-4 text-[12px]">Keep in my studies</button>
                      )}
                      <button onClick={() => setExamplePref(ex, inst, { hidden: !inst.hidden })} className="hc-caps hc-link text-[12px]">
                        {inst.hidden ? 'Show' : 'Hide'}
                      </button>
                    </td>
                  </tr>
                ))}
                {!visibleExamples.length && !showHidden && (
                  <tr><td colSpan={4} className="py-6 text-muted-foreground">No examples shown.</td></tr>
                )}
              </tbody>
            </table>
          )}
          {tab === 'examples' && hiddenExamples.length > 0 && (
            <button onClick={() => setShowHidden((v) => !v)} className="hc-caps hc-link mt-3 text-[12px]">
              {showHidden ? 'Leave out hidden examples' : `Show hidden examples (${hiddenExamples.length})`}
            </button>
          )}
        </div>
      </main>

      <aside className="hc-caps order-first flex flex-col gap-4 text-[13px] lg:order-none lg:min-h-0">
        <section className="grid gap-2">
          <span className="font-semibold">Start a study</span>
          <span className="text-[12.5px] normal-case text-muted-foreground">A study is the work behind one paper: its questions, places and periods. Its folder holds the data, the run records and the manuscript.</span>
          <button onClick={onNewStudy} className="flex items-center gap-2 border border-foreground px-3 py-2 text-left hover:bg-foreground hover:text-background">
            <PlusIcon size={15} /> New study
          </button>
          <button onClick={() => setView('workflows')} className="flex items-center gap-2 border border-border px-3 py-2 text-left text-muted-foreground hover:border-foreground hover:text-foreground">
            <StudyIcon size={15} /> From a workflow
          </button>
        </section>
        <section className="hidden gap-1.5 border-t border-border pt-3 normal-case lg:grid">
          <span className="hc-caps font-semibold">How a study runs</span>
          {['Scope: the place and period', 'Data: retrieved and checked', 'Analysis: a plan over the method graph', 'Results: numbers, figures, checks', 'Manuscript: assembled from run records'].map((t, i) => (
            <div key={t} className="grid grid-cols-[1.4rem_1fr] text-[12.5px] text-muted-foreground"><span className="tabular-nums">{i + 1}</span><span>{t}</span></div>
          ))}
        </section>
      </aside>
    </div>
  );
}

function StageBar({ stages }: { stages?: Record<string, StageState> }) {
  return (
    <div className="flex gap-[3px]" title={STAGES.map((k) => `${k}: ${stages?.[k]?.status || 'todo'}`).join('\n')}>
      {STAGES.map((k) => {
        const st = stages?.[k]?.status;
        return <span key={k} className={`h-1.5 w-5 ${st === 'done' ? 'bg-primary' : st === 'active' || st === 'running' ? 'bg-primary/50' : 'bg-border'}`} />;
      })}
    </div>
  );
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Dc|Usgs|Noaa)\b/g, (m) => m.toUpperCase());
