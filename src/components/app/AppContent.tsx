import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import Sidebar from '../sidebar/view/Sidebar';
import MainContent from '../main-content/view/MainContent';
import StudiesHome from '../shell/StudiesHome';
import ProjectDashboard from '../project-dashboard/view/ProjectDashboard';
import { TopBar, StudyHeader, AgentHeader, AgentReopen, AppFooter, useAgentDock } from '../shell/HydroShell';

import { useWebSocket } from '../../contexts/WebSocketContext';
import { useDeviceSettings } from '../../hooks/useDeviceSettings';
import { useSessionProtection } from '../../hooks/useSessionProtection';
import { useProjectsState } from '../../hooks/useProjectsState';

export default function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessionId } = useParams<{ sessionId?: string }>();
  const { isMobile } = useDeviceSettings({ trackPWA: false });
  const { ws, sendMessage, latestMessage, isConnected } = useWebSocket();
  const openStudyRef = useRef<(name: string) => void>(() => {});
  useEffect(() => {
    const on = (e: Event) => openStudyRef.current((e as CustomEvent<{ name: string }>).detail?.name);
    window.addEventListener('hydroclaw:open-study', on);
    return () => window.removeEventListener('hydroclaw:open-study', on);
  }, []);
  // Guide links in Settings (e.g. the Containers guide) open the Docs view.
  const openGuideRef = useRef<() => void>(() => {});
  useEffect(() => {
    const on = () => openGuideRef.current();
    window.addEventListener('hydroclaw:open-guide', on);
    return () => window.removeEventListener('hydroclaw:open-guide', on);
  }, []);

  const {
    activeSessions,
    processingSessions,
    markSessionAsActive,
    markSessionAsInactive,
    markSessionAsProcessing,
    markSessionAsNotProcessing,
    replaceTemporarySession,
  } = useSessionProtection();

  const {
    projects,
    selectedProject,
    selectedSession,
    activeTab,
    isLoadingProjects,
    externalMessageUpdate,
    importedProjectAnalysisPrompt,
    newSessionMode,
    setNewSessionMode,
    setActiveTab,
    setSidebarOpen,
    setIsInputFocused,
    setShowSettings,
    openSettings,
    fetchProjects,
    sidebarSharedProps,
    handleProjectSelect,
    handleSessionSelect,
    handleNewSession,
    handleOpenDashboard,
    handleNavigateToSession,
    handleStartWorkspaceQa,
    pendingAutoIntake,
    handleProjectCreatedWithIntake,
    clearPendingAutoIntake,
    clearImportedProjectAnalysisPrompt,
  } = useProjectsState({
    sessionId,
    navigate,
    latestMessage,
    isMobile,
    activeSessions,
  });


  useEffect(() => {
    window.refreshProjects = fetchProjects;

    return () => {
      if (window.refreshProjects === fetchProjects) {
        delete window.refreshProjects;
      }
    };
  }, [fetchProjects]);

  useEffect(() => {
    window.openSettings = openSettings;

    return () => {
      if (window.openSettings === openSettings) {
        delete window.openSettings;
      }
    };
  }, [openSettings]);

  useEffect(() => {
    window.handleProjectCreatedWithIntake = handleProjectCreatedWithIntake;

    return () => {
      if (window.handleProjectCreatedWithIntake === handleProjectCreatedWithIntake) {
        delete window.handleProjectCreatedWithIntake;
      }
    };
  }, [handleProjectCreatedWithIntake]);


  const [agentOpen, setAgentOpen] = useAgentDock();

  const mainContentProps = {
    projects,
    selectedProject,
    selectedSession,
    activeTab,
    setActiveTab,
    ws,
    sendMessage,
    latestMessage,
    isMobile,
    onMenuClick: () => setSidebarOpen(true),
    isLoading: isLoadingProjects,
    onInputFocusChange: setIsInputFocused,
    onSessionActive: markSessionAsActive,
    onSessionInactive: markSessionAsInactive,
    onSessionProcessing: markSessionAsProcessing,
    onSessionNotProcessing: markSessionAsNotProcessing,
    processingSessions,
    onReplaceTemporarySession: replaceTemporarySession,
    onNavigateToSession: (targetSessionId: string, targetProvider?: any, targetProjectName?: string) =>
      handleNavigateToSession(targetSessionId, targetProvider, targetProjectName),
    onShowSettings: () => setShowSettings(true),
    externalMessageUpdate,
    pendingAutoIntake,
    clearPendingAutoIntake,
    importedProjectAnalysisPrompt,
    clearImportedProjectAnalysisPrompt,
    onProjectSelect: handleProjectSelect,
    onStartWorkspaceQa: handleStartWorkspaceQa,
    newSessionMode,
    onNewSessionModeChange: setNewSessionMode,
  };

  const openSection = (tab: typeof activeTab) => {
    if (tab === 'dashboard') handleOpenDashboard();
    else { handleOpenDashboard(); setActiveTab(tab); }
  };
  openGuideRef.current = () => { setShowSettings(false); openSection('docs'); };
  const openStudy = (project: (typeof projects)[number]) => {
    handleProjectSelect(project);
    setActiveTab('researchlab');
  };
  // Pages outside a study (Methods → Add a capability) open one with a drafted request.
  openStudyRef.current = (name: string) => {
    const p = projects.find((x) => x.name === name);
    if (p) { openStudy(p); window.dispatchEvent(new Event('hydroclaw:open-agent')); }
  };
  return (
    <div className="fixed inset-0 flex flex-col bg-background text-foreground">
      <Sidebar {...sidebarSharedProps} modalsOnly />
      <TopBar selectedProject={selectedProject} activeTab={activeTab} onSection={openSection} onSettings={() => setShowSettings(true)} />
      {selectedProject && <StudyHeader project={selectedProject} activeTab={activeTab} onTab={setActiveTab} onStudies={() => openSection('dashboard')} />}
      <div className="min-h-0 flex-1">
        <MainContent
          {...mainContentProps}
          frame="study"
          agentOpen={agentOpen}
          agentReopen={<AgentReopen onOpen={() => setAgentOpen(true)} />}
          agentHeader={selectedProject ? (
            <AgentHeader project={selectedProject} selectedSession={selectedSession}
              onSelect={handleSessionSelect} onNew={() => handleNewSession(selectedProject)} onCollapse={() => setAgentOpen(false)} />
          ) : null}
          home={(
            <StudiesHome
              projects={projects}
              onOpenStudy={openStudy}
              onNewStudy={() => window.dispatchEvent(new Event('hydroclaw:new-study'))}
              onDeleted={(name) => sidebarSharedProps.onProjectDelete?.(name)}
              workflows={<ProjectDashboard compact projects={projects} onProjectAction={(project: any, tab: any, sessionId?: string, provider?: any) => { handleProjectSelect(project); setActiveTab(tab); if (sessionId && tab === 'chat') handleNavigateToSession(sessionId, provider, project.name); }} />}
            />
          )}
        />
      </div>
      {!selectedProject && <AppFooter />}
    </div>
  );
}
