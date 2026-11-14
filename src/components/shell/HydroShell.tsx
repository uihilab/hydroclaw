import { useEffect, useMemo, useState } from 'react';
import type { AppTab, Project, ProjectSession } from '../../types/app';
import { useTheme } from '../../contexts/ThemeContext';
import { getAllSessions, getSessionName } from '../sidebar/utils/utils';
import { useTranslation } from 'react-i18next';
import { StudyNameInput } from './StudyName';
import {
  AgentIcon, BenchmarkIcon, BranchIcon, BrandMark, CloseIcon, CollapseRightIcon, ComputeIcon, DocsIcon, FilesIcon, GaugeIcon, LiteratureIcon,
  MenuIcon, MethodsIcon, PlusIcon, SettingsIcon, ShellIcon, StudiesIcon, StudyIcon, ThemeIcon,
} from '../icons/HydroIcons';

// The HydroClaw frame (after FluxCell): a header with the wordmark and the
// sections in groups (research, reference, settings); inside a study, a tinted
// bar with the study under Studies, its pages (the study and its data sources),
// and the workbench (files, shell, versions, compute) as a labeled group; the
// page; and the agent docked on the right. Below 1024 px the agent opens over the page,
// and below 768 px the sections move into a menu.

/** True below the width where the agent can dock beside the page. */
export function useNarrow(query = '(max-width: 1023px)') {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return narrow;
}

type Section = { tab: AppTab; label: string; Icon: (p: { size?: number }) => JSX.Element };
// Research sections, then reference.
const SECTION_GROUPS: Section[][] = [
  [
    { tab: 'dashboard', label: 'Studies', Icon: StudiesIcon },
    { tab: 'skills', label: 'Methods', Icon: MethodsIcon },
    { tab: 'news', label: 'Literature', Icon: LiteratureIcon },
  ],
  [
    { tab: 'benchmark', label: 'Benchmark', Icon: BenchmarkIcon },
    { tab: 'docs', label: 'Docs', Icon: DocsIcon },
  ],
];
const SECTIONS = SECTION_GROUPS.flat();
const STUDY_TABS: Section[] = [
  { tab: 'researchlab', label: 'Study', Icon: StudyIcon },
  { tab: 'hydroworkspace', label: 'Data sources', Icon: GaugeIcon },
];
const WORKBENCH: Section[] = [
  { tab: 'files', label: 'Files', Icon: FilesIcon },
  { tab: 'shell', label: 'Shell', Icon: ShellIcon },
  { tab: 'git', label: 'Versions', Icon: BranchIcon },
  { tab: 'compute', label: 'Compute', Icon: ComputeIcon },
];

export function TopBar({ selectedProject, activeTab, onSection, onSettings }: {
  selectedProject: Project | null; activeTab: AppTab; onSection: (tab: AppTab) => void; onSettings: () => void;
}) {
  const { toggleDarkMode } = useTheme() as { toggleDarkMode: () => void };
  const current = selectedProject ? 'dashboard' : activeTab;
  const [menu, setMenu] = useState(false);
  const go = (tab: AppTab) => { setMenu(false); onSection(tab); };
  const isCurrent = (tab: AppTab) => current === tab;
  return (
    <header className="hc-caps relative flex items-center justify-between gap-4 border-b border-border px-4 py-2.5 text-[13px] md:items-end md:gap-8 md:px-6 md:pb-3 md:pt-4">
      <div className="flex min-w-0 items-baseline gap-4">
        <button onClick={() => go('dashboard')} className="flex items-center gap-2 text-foreground md:gap-2.5" aria-label="HydroClaw home">
          <BrandMark size={34} className="h-7 w-7 text-[#0B2A4A] dark:text-slate-100 md:h-[34px] md:w-[34px]" />
          <span className="hc-wordmark text-[22px] md:text-[30px]">HydroClaw</span>
        </button>
      </div>
      <nav className="hidden items-center gap-5 whitespace-nowrap md:flex lg:gap-6">
        {SECTION_GROUPS.map((group, i) => (
          <div key={i} className="flex items-center gap-5 lg:gap-6">
            {i > 0 && <span className="h-4 border-l border-border" />}
            {group.map(({ tab, label, Icon }) => (
              <button key={tab} onClick={() => go(tab)} aria-current={isCurrent(tab) ? 'page' : undefined} title={label}
                className="hc-link flex items-center gap-1.5">
                <Icon size={16} /><span className="hidden lg:inline">{label}</span>
              </button>
            ))}
          </div>
        ))}
        <span className="h-4 border-l border-border" />
        <button onClick={onSettings} className="hc-link flex items-center gap-1.5" title="Settings"><SettingsIcon size={16} /><span className="hidden lg:inline">Settings</span></button>
        <button onClick={toggleDarkMode} className="hc-link" aria-label="Light or dark"><ThemeIcon size={16} /></button>
      </nav>
      <div className="flex items-center gap-4 md:hidden">
        <button onClick={toggleDarkMode} className="hc-link" aria-label="Light or dark"><ThemeIcon size={18} /></button>
        <button onClick={() => setMenu((m) => !m)} className="hc-link" aria-expanded={menu} aria-label={menu ? 'Close menu' : 'Menu'}>
          {menu ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
        </button>
      </div>
      {/* Above the map panes (Leaflet uses z-index 400-1000); a tap outside closes it. */}
      {menu && <button className="fixed inset-0 z-[1090] cursor-default md:hidden" aria-label="Close menu" onClick={() => setMenu(false)} />}
      {menu && (
        <nav className="absolute inset-x-0 top-full z-[1100] flex flex-col border-b border-border bg-background px-4 py-1 shadow-lg md:hidden">
          {SECTIONS.map(({ tab, label, Icon }) => (
            <button key={tab} onClick={() => go(tab)} aria-current={isCurrent(tab) ? 'page' : undefined}
              className="hc-link flex items-center gap-2.5 py-2.5"><Icon size={16} />{label}</button>
          ))}
          <button onClick={() => { setMenu(false); onSettings(); }} className="hc-link flex items-center gap-2.5 border-t border-border py-2.5">
            <SettingsIcon size={16} />Settings
          </button>
        </nav>
      )}
    </header>
  );
}

/** Footer (after FluxCell): the lab that builds HydroClaw, and where to read more. */
export function AppFooter() {
  return (
    <footer className="flex items-center justify-between gap-4 border-t border-border px-4 py-2 text-[12px] text-muted-foreground md:gap-6 md:px-6">
      <a href="https://hydroinformatics.tulane.edu/" target="_blank" rel="noopener noreferrer" title="HydroInformatics Lab @ Tulane University"
        className="flex items-center gap-3 text-muted-foreground hover:text-foreground">
        <img src="/logo_hilab.png" alt="HILab" className="h-9 w-9 rounded-sm bg-white object-contain p-0.5 md:h-11 md:w-11" />
        <span className="leading-tight"><span className="block text-[12.5px] font-semibold tracking-[.03em] text-foreground/90">HydroInformatics Lab</span>
          <span className="block text-[11.5px]">@Tulane University</span></span>
      </a>
      <nav className="hc-caps flex items-center gap-5 text-[12.5px]">
        <a className="hc-link" href="https://github.com/uihilab/hydroclaw" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a className="hc-link" href="https://github.com/uihilab/hydroclaw/blob/dev/CONTRIBUTING.md" target="_blank" rel="noopener noreferrer">Contributing</a>
      </nav>
    </footer>
  );
}

export function StudyHeader({ project, activeTab, onTab, onStudies }: {
  project: Project; activeTab: AppTab; onTab: (tab: AppTab) => void; onStudies: () => void;
}) {
  const shown = activeTab === 'chat' ? 'researchlab' : activeTab;
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setRenaming(false), [project.name]);
  const link = ({ tab, label, Icon }: Section) => (
    <button key={tab} onClick={() => onTab(tab)} aria-current={shown === tab ? 'page' : undefined} className="hc-link flex items-center gap-1.5">
      <Icon size={15} />{label}
    </button>
  );
  return (
    <div className="hc-caps flex flex-col gap-1.5 border-b border-border bg-muted/40 px-4 py-2 text-[13px] md:flex-row md:items-center md:justify-between md:gap-6 md:px-6 md:py-2">
      <div className="flex min-w-0 items-baseline gap-2">
        <button onClick={onStudies} className="hc-link shrink-0 text-[12px] text-muted-foreground" title="All studies">Studies</button>
        <span className="text-muted-foreground/60" aria-hidden>/</span>
        {renaming
          ? <StudyNameInput project={project} className="w-full max-w-[28rem] text-[15px] font-semibold normal-case tracking-normal md:text-[17px]" onDone={(err) => { setRenaming(false); if (err) window.alert(err); }} />
          : (
            <button type="button" onClick={() => setRenaming(true)} title="Rename the study"
              className="group flex min-w-0 items-baseline gap-1.5 text-left">
              <span className="truncate text-[15px] font-semibold tracking-[.02em] text-foreground md:text-[17px]">{project.displayName}</span>
              <span className="text-[11px] text-muted-foreground opacity-60 group-hover:text-foreground group-hover:opacity-100">Rename</span>
            </button>
          )}
      </div>
      {/* On a phone the study's sections scroll sideways. */}
      <nav className="scrollbar-hide -mx-4 flex items-center gap-5 overflow-x-auto whitespace-nowrap px-4 md:mx-0 md:px-0" aria-label="Study">
        {STUDY_TABS.map(link)}
        <div role="group" aria-label="Workbench" className="flex shrink-0 items-center gap-4 rounded-sm border border-border bg-background px-3 py-1">
          <span className="border-r border-border pr-3 text-[11px] font-semibold text-muted-foreground">Workbench</span>
          {WORKBENCH.map(link)}
        </div>
      </nav>
    </div>
  );
}

/** Header of the docked agent: the conversation, a new one, and collapse. */
export function AgentHeader({ project, selectedSession, onSelect, onNew, onCollapse }: {
  project: Project; selectedSession: ProjectSession | null; onSelect: (s: ProjectSession) => void; onNew: () => void; onCollapse: () => void;
}) {
  const { t } = useTranslation('sidebar');
  const sessions = useMemo(() => getAllSessions(project, {}), [project]);
  // Provider failures (usage limits, sign-in, a model server error) stay visible here.
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setFailure((e as CustomEvent<{ message: string }>).detail?.message || 'The agent stopped with an error.');
    window.addEventListener('hydroclaw:agent-error', on);
    return () => window.removeEventListener('hydroclaw:agent-error', on);
  }, []);
  return (
    <>
    <div className="hc-caps flex items-center gap-2 border-b border-border px-3 py-2 text-[12.5px]">
      <AgentIcon size={16} className="shrink-0 text-primary" />
      <span className="font-semibold">Agent</span>
      <select value={selectedSession?.id || ''} onChange={(e) => { const s = sessions.find((x) => x.id === e.target.value); if (s) onSelect(s); }}
        className="min-w-0 flex-1 truncate border-0 bg-transparent py-0.5 text-[12.5px] normal-case text-muted-foreground outline-none" aria-label="Conversation">
        <option value="">New conversation</option>
        {sessions.map((s) => <option key={`${s.__provider}:${s.id}`} value={s.id}>{getSessionName(s, t)} · {s.__provider}</option>)}
      </select>
      <button onClick={onNew} className="hc-link" title="New conversation" aria-label="New conversation"><PlusIcon size={15} /></button>
      <button onClick={onCollapse} className="hc-link" title="Hide the agent" aria-label="Hide the agent"><CollapseRightIcon size={15} /></button>
    </div>
    {failure && (
      <div role="alert" className="flex items-start gap-2 border-b border-destructive/40 border-l-2 border-l-destructive bg-destructive/5 px-3 py-2 text-[12.5px] text-foreground">
        <span className="min-w-0 flex-1 break-words"><span className="hc-caps mr-1.5 font-semibold text-destructive">Agent error</span>{failure}</span>
        <button onClick={() => setFailure(null)} className="hc-link shrink-0" aria-label="Dismiss">✕</button>
      </div>
    )}
    </>
  );
}

export function useAgentDock() {
  const [open, setOpen] = useState(() => {
    // Below 1024 px the agent covers the page, so a reload starts with it closed.
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return false;
    try { return localStorage.getItem('hydroclaw-agent-open') !== 'false'; } catch { return true; }
  });
  const set = (v: boolean) => { setOpen(v); try { localStorage.setItem('hydroclaw-agent-open', String(v)); } catch { /* private mode */ } };
  // Pages that hand the agent a request (e.g. Data → fetch) open it.
  useEffect(() => {
    const show = () => set(true);
    window.addEventListener('hydroclaw:open-agent', show);
    return () => window.removeEventListener('hydroclaw:open-agent', show);
  }, []);
  return [open, set] as const;
}

const DOCK_DEFAULT = 432;
const DOCK_MIN = 320;
// The page beside the docked agent keeps at least this much.
const PAGE_MIN = 480;
const readDockWidth = () => {
  try { return Number(localStorage.getItem('hydroclaw-agent-width')) || DOCK_DEFAULT; } catch { return DOCK_DEFAULT; }
};

/**
 * Width of the docked agent, set by dragging its left edge (double-click
 * resets it). It keeps at least DOCK_MIN and leaves the page PAGE_MIN; when
 * the window narrows, the shown width shrinks and the saved one is kept.
 */
export function useAgentDockWidth() {
  const [width, setWidth] = useState(readDockWidth);
  // Re-render on window resize so the shown width is clamped again.
  const [, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const clamp = (w: number) => Math.round(Math.max(DOCK_MIN, Math.min(w, window.innerWidth - PAGE_MIN)));
  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    let last = width;
    const move = (ev: MouseEvent) => { last = clamp(window.innerWidth - ev.clientX); setWidth(last); };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try { localStorage.setItem('hydroclaw-agent-width', String(last)); } catch { /* private mode */ }
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const reset = () => {
    setWidth(DOCK_DEFAULT);
    try { localStorage.removeItem('hydroclaw-agent-width'); } catch { /* private mode */ }
  };
  return { width: clamp(width), startDrag, reset };
}

export function AgentReopen({ onOpen }: { onOpen: () => void }) {
  return (
    <>
      <button onClick={onOpen} className="hc-caps hidden w-9 flex-col items-center gap-2 border-l border-border pt-3 text-[11px] text-muted-foreground hover:text-foreground lg:flex" title="Show the agent">
        <AgentIcon size={16} className="text-primary" />
        <span style={{ writingMode: 'vertical-rl' }}>Agent</span>
      </button>
      <button onClick={onOpen} className="hc-caps fixed bottom-4 right-4 z-30 flex items-center gap-2 rounded-sm border border-border bg-background px-3.5 py-2.5 text-[12.5px] font-semibold text-foreground shadow-lg lg:hidden" title="Show the agent">
        <AgentIcon size={16} className="text-primary" />Agent
      </button>
    </>
  );
}
