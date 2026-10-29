import { Settings, Sparkles, PanelLeftOpen, LayoutDashboard, Library, FlaskConical, Blocks } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { AppTab } from '../../../../types/app';

type SidebarCollapsedProps = {
  onExpand: () => void;
  onShowSettings: () => void;
  updateAvailable: boolean;
  onShowVersionModal: () => void;
  t: TFunction;
  activeTab: AppTab;
  onOpenDashboard: () => void;
  onOpenSkills: () => void;
  onOpenNews: () => void;
  onOpenBenchmark: () => void;
};

export default function SidebarCollapsed({
  onExpand,
  onShowSettings,
  updateAvailable,
  onShowVersionModal,
  t,
  activeTab,
  onOpenDashboard,
  onOpenSkills,
  onOpenNews,
  onOpenBenchmark,
}: SidebarCollapsedProps) {
  const navButtonClass = (tab: AppTab) =>
    `w-8 h-8 rounded-lg flex items-center justify-center transition-colors group ${
      activeTab === tab ? 'bg-accent text-foreground' : 'hover:bg-accent/80 text-muted-foreground'
    }`;

  return (
    <div className="h-full flex flex-col items-center py-3 gap-1 bg-background/80 backdrop-blur-sm w-12">
      {/* Expand button with brand logo */}
      <button
        onClick={onExpand}
        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-accent/80 transition-colors group"
        aria-label={t('common:versionUpdate.ariaLabels.showSidebar')}
        title={t('common:versionUpdate.ariaLabels.showSidebar')}
      >
        <PanelLeftOpen className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
      </button>

      <div className="nav-divider w-6 my-1" />

      {/* Main navigation — collapsing the sidebar shouldn't mean losing access to these */}
      <button
        onClick={onOpenDashboard}
        className={navButtonClass('dashboard')}
        aria-label={t('common:projectDashboard.title')}
        title={t('common:projectDashboard.title')}
      >
        <LayoutDashboard className="w-4 h-4 group-hover:text-foreground transition-colors" />
      </button>
      <button
        onClick={onOpenNews}
        className={navButtonClass('news')}
        aria-label={t('navigation.hydroLiterature', { defaultValue: 'Hydro Literature' })}
        title={t('navigation.hydroLiterature', { defaultValue: 'Hydro Literature' })}
      >
        <Library className="w-4 h-4 group-hover:text-foreground transition-colors" />
      </button>
      <button
        onClick={onOpenBenchmark}
        className={navButtonClass('benchmark')}
        aria-label={'Benchmark'}
        title={'Benchmark'}
      >
        <FlaskConical className="w-4 h-4 group-hover:text-foreground transition-colors" />
      </button>
      <button
        onClick={onOpenSkills}
        className={navButtonClass('skills')}
        aria-label={t('common:projectDashboard.skillsTitle')}
        title={t('common:projectDashboard.skillsTitle')}
      >
        <Blocks className="w-4 h-4 group-hover:text-foreground transition-colors" />
      </button>

      <div className="nav-divider w-6 my-1" />

      {/* Settings */}
      <button
        onClick={onShowSettings}
        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-accent/80 transition-colors group"
        aria-label={t('actions.settings')}
        title={t('actions.settings')}
      >
        <Settings className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
      </button>

      {/* Update indicator */}
      {updateAvailable && (
        <button
          onClick={onShowVersionModal}
          className="relative w-8 h-8 rounded-lg flex items-center justify-center hover:bg-accent/80 transition-colors"
          aria-label={t('common:versionUpdate.ariaLabels.updateAvailable')}
          title={t('common:versionUpdate.ariaLabels.updateAvailable')}
        >
          <Sparkles className="w-4 h-4 text-blue-500" />
          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
        </button>
      )}
    </div>
  );
}
