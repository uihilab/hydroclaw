import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { api } from '../utils/api';
import { queueWorkspaceQaDraft } from '../utils/workspaceQa';
import { getAllSessions } from '../components/sidebar/utils/utils';
import type {
  AppSocketMessage,
  AppTab,
  ImportedProjectAnalysisPrompt,
  LoadingProgress,
  ProjectCreationOptions,
  Project,
  ProjectSession,
  SessionProvider,
  ProjectsUpdatedMessage,
  PendingAutoIntake,
  SessionMode,
} from '../types/app';

declare global {
  interface Window {
    handleProjectCreatedWithIntake?: (project: Project, options?: ProjectCreationOptions) => void;
  }
}

const SESSION_MODE_STORAGE_KEY = 'hydroclaw-new-session-mode';

const isSessionMode = (value: string | null | undefined): value is SessionMode =>
  value === 'research' || value === 'workspace_qa';

const readStoredNewSessionMode = (): SessionMode => {
  if (typeof window === 'undefined') {
    return 'research';
  }

  const stored = window.sessionStorage.getItem(SESSION_MODE_STORAGE_KEY);
  return isSessionMode(stored) ? stored : 'research';
};

const persistNewSessionMode = (mode: SessionMode) => {
  if (typeof window === 'undefined') {
    return;
  }

  window.sessionStorage.setItem(SESSION_MODE_STORAGE_KEY, mode);
};

type UseProjectsStateArgs = {
  sessionId?: string;
  navigate: NavigateFunction;
  latestMessage: AppSocketMessage | null;
  isMobile: boolean;
  activeSessions: Set<string>;
};

const serialize = (value: unknown) => JSON.stringify(value ?? null);

const projectsHaveChanges = (
  prevProjects: Project[],
  nextProjects: Project[],
  includeExternalSessions: boolean,
): boolean => {
  if (prevProjects.length !== nextProjects.length) {
    return true;
  }

  return nextProjects.some((nextProject, index) => {
    const prevProject = prevProjects[index];
    if (!prevProject) {
      return true;
    }

    const baseChanged =
      nextProject.name !== prevProject.name ||
      nextProject.displayName !== prevProject.displayName ||
      nextProject.fullPath !== prevProject.fullPath ||
      serialize(nextProject.sessionMeta) !== serialize(prevProject.sessionMeta) ||
      serialize(nextProject.sessions) !== serialize(prevProject.sessions);

    if (baseChanged) {
      return true;
    }

    if (!includeExternalSessions) {
      return false;
    }

    return (
      serialize(nextProject.cursorSessions) !== serialize(prevProject.cursorSessions) ||
      serialize(nextProject.codexSessions) !== serialize(prevProject.codexSessions)
    );
  });
};

// A background refresh (server broadcast or manual poll) can race the server
// registering a just-created project — e.g. one scaffolded from a Project
// Dashboard workflow via /api/projects/create-workspace. If that snapshot is
// momentarily stale, don't let it silently drop the project the user
// currently has open out of the sidebar; legitimate deletions go through
// handleProjectDelete instead, which removes the project locally itself.
const withSelectedProjectPreserved = (
  nextProjects: Project[],
  selectedProject: Project | null,
): Project[] => {
  if (!selectedProject || nextProjects.some((project) => project.name === selectedProject.name)) {
    return nextProjects;
  }

  return [...nextProjects, selectedProject];
};

const getProjectSessions = (project: Project): ProjectSession[] => {
  return [
    ...(project.sessions ?? []),
    ...(project.codexSessions ?? []),
    ...(project.cursorSessions ?? []),
    ...(project.geminiSessions ?? []),
    ...(project.agentSessions ?? []),
  ];
};

const isUpdateAdditive = (
  currentProjects: Project[],
  updatedProjects: Project[],
  selectedProject: Project | null,
  selectedSession: ProjectSession | null,
): boolean => {
  if (!selectedProject || !selectedSession) {
    return true;
  }

  const currentSelectedProject = currentProjects.find((project) => project.name === selectedProject.name);
  const updatedSelectedProject = updatedProjects.find((project) => project.name === selectedProject.name);

  if (!currentSelectedProject || !updatedSelectedProject) {
    return false;
  }

  const currentSelectedSession = getProjectSessions(currentSelectedProject).find(
    (session) => session.id === selectedSession.id,
  );
  const updatedSelectedSession = getProjectSessions(updatedSelectedProject).find(
    (session) => session.id === selectedSession.id,
  );

  if (!currentSelectedSession || !updatedSelectedSession) {
    return false;
  }

  return (
    currentSelectedSession.id === updatedSelectedSession.id &&
    currentSelectedSession.title === updatedSelectedSession.title &&
    currentSelectedSession.created_at === updatedSelectedSession.created_at &&
    currentSelectedSession.updated_at === updatedSelectedSession.updated_at
  );
};

  const buildTransientSession = (
    sessionId: string,
    provider: ProjectSession['__provider'] = 'claude',
    projectName?: string,
  ): ProjectSession => ({
    id: sessionId,
    name: 'Agent session',
    summary: 'Agent session',
    mode: 'research',
    __provider: provider,
    __projectName: projectName,
    createdAt: new Date().toISOString(),
    lastActivity: new Date().toISOString(),
  });

export function useProjectsState({
  sessionId,
  navigate,
  latestMessage,
  isMobile,
  activeSessions,
}: UseProjectsStateArgs) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [selectedSession, setSelectedSession] = useState<ProjectSession | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress | null>(null);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('agent');
  const [externalMessageUpdate, setExternalMessageUpdate] = useState(0);
  const [pendingAutoIntake, setPendingAutoIntake] = useState<PendingAutoIntake | null>(null);
  const [importedProjectAnalysisPrompt, setImportedProjectAnalysisPrompt] = useState<ImportedProjectAnalysisPrompt | null>(null);
  const [newSessionMode, setNewSessionMode] = useState<SessionMode>(() => readStoredNewSessionMode());

  const loadingProgressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const projectsUpdateDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingProjectsMessageRef = useRef<ProjectsUpdatedMessage | null>(null);

  const fetchProjects = useCallback(async () => {
    try {
      setIsLoadingProjects(true);
      const response = await api.projects();
      const projectData = (await response.json()) as Project[];

      setProjects((prevProjects) => {
        if (prevProjects.length === 0) {
          return projectData;
        }

        return projectsHaveChanges(prevProjects, projectData, true)
          ? projectData
          : prevProjects;
      });
    } catch (error) {
      console.error('Error fetching projects:', error);
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  const openSettings = useCallback((tab = 'agent') => {
    setSettingsInitialTab(tab);
    setShowSettings(true);
  }, []);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    if (!latestMessage) {
      return;
    }

    if (latestMessage.type === 'session-created' && latestMessage.sessionId && latestMessage.provider) {
      const rawMode = latestMessage.mode;
      const modeValue = typeof rawMode === 'string' ? rawMode : null;
      const sessionMode: SessionMode = isSessionMode(modeValue) ? modeValue : 'research';

      setProjects((prevProjects) => {
        // IMPORTANT: this effect has `projects` in its own dependency array
        // (see the end of this effect). Returning a brand-new array/object
        // identity here on every run — even when nothing actually changed for
        // a given project — makes `projects` "change" on every render, which
        // re-triggers this same effect, which changes `projects` again: an
        // infinite render loop ("Maximum update depth exceeded"). Only touch
        // the specific project/session that actually matched sessionId, and
        // bail out to the exact previous references otherwise so setState
        // is a true no-op when nothing changed.
        let anyProjectChanged = false;

        const nextProjects = prevProjects.map((project) => {
          const updateSessionList = (
            sessions: ProjectSession[] | undefined,
            provider: ProjectSession['__provider'],
          ): ProjectSession[] | undefined => {
            if (!Array.isArray(sessions)) {
              return sessions;
            }

            let changed = false;
            const nextSessions = sessions.map((session) => {
              if (session.id !== latestMessage.sessionId) {
                return session;
              }

              // Only actually replace this session if something is really
              // different — matching by id alone (regardless of whether mode/
              // __provider already hold these exact values) made this run
              // "changed" on every re-render for the one project holding the
              // live session, which fed right back into this effect's own
              // `projects` dependency and looped forever.
              const nextProvider = session.__provider || provider;
              if (session.mode === sessionMode && session.__provider === nextProvider) {
                return session;
              }

              changed = true;
              return {
                ...session,
                mode: sessionMode,
                __provider: nextProvider,
              };
            });

            return changed ? nextSessions : sessions;
          };

          const nextSessions = updateSessionList(project.sessions, 'claude');
          const nextCursorSessions = updateSessionList(project.cursorSessions, 'cursor');
          const nextCodexSessions = updateSessionList(project.codexSessions, 'codex');
          const nextGeminiSessions = updateSessionList(project.geminiSessions, 'gemini');

          const projectChanged =
            nextSessions !== project.sessions ||
            nextCursorSessions !== project.cursorSessions ||
            nextCodexSessions !== project.codexSessions ||
            nextGeminiSessions !== project.geminiSessions;

          if (!projectChanged) {
            return project;
          }

          anyProjectChanged = true;
          return {
            ...project,
            sessions: nextSessions,
            cursorSessions: nextCursorSessions,
            codexSessions: nextCodexSessions,
            geminiSessions: nextGeminiSessions,
          };
        });

        return anyProjectChanged ? nextProjects : prevProjects;
      });

      setSelectedSession((previous) => {
        if (!previous || previous.id !== latestMessage.sessionId || previous.mode === sessionMode) {
          return previous;
        }

        return {
          ...previous,
          mode: sessionMode,
        };
      });
    }

    if (latestMessage.type === 'loading_progress') {
      if (loadingProgressTimeoutRef.current) {
        clearTimeout(loadingProgressTimeoutRef.current);
        loadingProgressTimeoutRef.current = null;
      }

      setLoadingProgress(latestMessage as LoadingProgress);

      if (latestMessage.phase === 'complete') {
        loadingProgressTimeoutRef.current = setTimeout(() => {
          setLoadingProgress(null);
          loadingProgressTimeoutRef.current = null;
        }, 500);
      }

      return;
    }

    // A turn sent from a chat app (Settings → Messaging): the conversation shown here changed.
    if (latestMessage.type === 'session-external-update') {
      if (selectedSession && latestMessage.sessionId === selectedSession.id && !activeSessions.has(selectedSession.id)) {
        setExternalMessageUpdate((prev) => prev + 1);
      }
      return;
    }

    if (latestMessage.type !== 'projects_updated') {
      return;
    }

    pendingProjectsMessageRef.current = latestMessage as ProjectsUpdatedMessage;

    if (projectsUpdateDebounceRef.current) {
      return;
    }

    projectsUpdateDebounceRef.current = setTimeout(() => {
      projectsUpdateDebounceRef.current = null;
      const projectsMessage = pendingProjectsMessageRef.current;
      pendingProjectsMessageRef.current = null;

      if (!projectsMessage) {
        return;
      }

      if (projectsMessage.changedFile && selectedSession && selectedProject) {
        const normalized = projectsMessage.changedFile.replace(/\\/g, '/');
        const changedFileParts = normalized.split('/');

        if (changedFileParts.length >= 1) {
          const filename = changedFileParts[changedFileParts.length - 1];

          // Codex names its transcripts rollout-<time>-<session id>.jsonl.
          if (filename === `${selectedSession.id}.jsonl` || filename.endsWith(`-${selectedSession.id}.jsonl`)) {
            const isSessionActive = activeSessions.has(selectedSession.id);

            if (!isSessionActive) {
              setExternalMessageUpdate((prev) => prev + 1);
            }
          }
        }
      }

      const hasActiveSession =
        (selectedSession && activeSessions.has(selectedSession.id)) ||
        (activeSessions.size > 0 && Array.from(activeSessions).some((id) => id.startsWith('new-session-')));

      const updatedProjects = projectsMessage.projects;

      if (
        hasActiveSession &&
        !isUpdateAdditive(projects, updatedProjects, selectedProject, selectedSession)
      ) {
        return;
      }

      setProjects(withSelectedProjectPreserved(updatedProjects, selectedProject));

      if (!selectedProject) {
        return;
      }

      const updatedSelectedProject = updatedProjects.find(
        (project) => project.name === selectedProject.name,
      );

      if (!updatedSelectedProject) {
        return;
      }

      if (serialize(updatedSelectedProject) !== serialize(selectedProject)) {
        setSelectedProject(updatedSelectedProject);
      }

      if (!selectedSession) {
        return;
      }

      const updatedSelectedSession = getProjectSessions(updatedSelectedProject).find(
        (session) => session.id === selectedSession.id,
      );

      // The refreshed list holds only each provider's most recent chats, so an open chat missing
      // from it stays open (deselecting it here made chats vanish while an agent was working).
      // Deleting a chat clears the selection in handleSessionDelete.
      if (updatedSelectedSession && serialize(updatedSelectedSession) !== serialize(selectedSession)) {
        setSelectedSession(updatedSelectedSession);
      }
    }, 250);
  }, [latestMessage, selectedProject, selectedSession, activeSessions, projects]);

  useEffect(() => {
    return () => {
      if (loadingProgressTimeoutRef.current) {
        clearTimeout(loadingProgressTimeoutRef.current);
        loadingProgressTimeoutRef.current = null;
      }
      if (projectsUpdateDebounceRef.current) {
        clearTimeout(projectsUpdateDebounceRef.current);
        projectsUpdateDebounceRef.current = null;
      }
      pendingProjectsMessageRef.current = null;
    };
  }, []);

  const handleNavigateToSession = useCallback((
    targetSessionId: string,
    targetProvider?: ProjectSession['__provider'],
    targetProjectName?: string,
  ) => {
    if (!targetSessionId) {
      return;
    }

    const shouldSwitchTab = !selectedSession || selectedSession.id !== targetSessionId;
    let matchedProject: Project | null = null;
    let matchedSession: ProjectSession | null = null;

    const targetProject = targetProjectName
      ? projects.find((project) => project.name === targetProjectName)
      : null;

    for (const project of projects) {
      const claudeSession = project.sessions?.find((session) => session.id === targetSessionId);
      if (claudeSession) {
        matchedProject = project;
        matchedSession = { ...claudeSession, __provider: 'claude' };
        break;
      }

      const cursorSession = project.cursorSessions?.find((session) => session.id === targetSessionId);
      if (cursorSession) {
        matchedProject = project;
        matchedSession = { ...cursorSession, __provider: 'cursor' };
        break;
      }

      const codexSession = project.codexSessions?.find((session) => session.id === targetSessionId);
      if (codexSession) {
        matchedProject = project;
        matchedSession = { ...codexSession, __provider: 'codex' };
        break;
      }

      const geminiSession = project.geminiSessions?.find((session) => session.id === targetSessionId);
      if (geminiSession) {
        matchedProject = project;
        matchedSession = { ...geminiSession, __provider: 'gemini' };
        break;
      }

      const agentSession = project.agentSessions?.find((session) => session.id === targetSessionId);
      if (agentSession) {
        matchedProject = project;
        matchedSession = { ...agentSession, __provider: (agentSession.provider as SessionProvider) || 'openai-compatible' };
        break;
      }
    }

    const providerHint = targetProvider ?? matchedSession?.__provider;
    const sessionToSelect =
      matchedSession
      || (targetProvider ? buildTransientSession(targetSessionId, providerHint, targetProject?.name || selectedProject?.name) : null);

    const projectToSelect = matchedProject || targetProject;
    if (projectToSelect && selectedProject?.name !== projectToSelect.name) {
      setSelectedProject(projectToSelect);
    }

    if (sessionToSelect && (selectedSession?.id !== targetSessionId || selectedSession.__provider !== sessionToSelect.__provider)) {
      setSelectedSession(sessionToSelect);
    }

    if (shouldSwitchTab) {
      setActiveTab('chat');
    }

    if (sessionToSelect) {
      navigate(`/session/${targetSessionId}`);
    }
  }, [navigate, projects, selectedProject?.name, selectedSession?.id, selectedSession?.__provider]);

  // Open the session the URL names, once per session id. React Router 7 applies a navigation in a
  // transition, so after leaving a study (Studies, the wordmark) the old /session/:id is still in
  // the URL for a render while the selection is already cleared; re-running for that id would
  // reopen the study. A session not yet in the project list is tried again when the list updates.
  const openedSessionRef = useRef<string | null>(null);
  const triedSessionRef = useRef<{ id: string; projects: Project[] } | null>(null);
  useEffect(() => {
    if (!sessionId) {
      openedSessionRef.current = null;
      triedSessionRef.current = null;
      return;
    }
    if (projects.length === 0 || openedSessionRef.current === sessionId) {
      return;
    }
    // An unknown session is tried once per project list, not again on every re-render.
    if (triedSessionRef.current?.id === sessionId && triedSessionRef.current.projects === projects) {
      return;
    }
    triedSessionRef.current = { id: sessionId, projects };
    const known = projects.some((project) => [project.sessions, project.cursorSessions, project.codexSessions, project.geminiSessions, project.agentSessions]
      .some((list) => list?.some((session) => session.id === sessionId)));
    if (known) {
      openedSessionRef.current = sessionId;
    }
    handleNavigateToSession(sessionId);
  }, [sessionId, projects, handleNavigateToSession]);

  const handleProjectSelect = useCallback(
    (project: Project) => {
      setSelectedProject(project);
      // A project can be selected before it's ever landed in `projects` (e.g.
      // one just scaffolded from a Project Dashboard workflow) — add it now
      // instead of waiting on the next refresh/broadcast to notice it.
      setProjects((prevProjects) =>
        prevProjects.some((p) => p.name === project.name) ? prevProjects : [...prevProjects, project],
      );
      // A study opens on its latest conversation, the one messaging apps
      // continue too; the agent's + starts a new one.
      const latest = getAllSessions(project, {})[0] || null;
      setSelectedSession(latest);
      setActiveTab((currentTab) =>
        currentTab === 'dashboard' || currentTab === 'news' || currentTab === 'skills'
          ? 'chat'
          : currentTab,
      );
      navigate(latest ? `/session/${latest.id}` : '/');

      if (isMobile) {
        setSidebarOpen(false);
      }
    },
    [isMobile, navigate],
  );

  const handleSessionSelect = useCallback(
    (session: ProjectSession) => {
      setSelectedSession(session);

      if (session.mode) {
        persistNewSessionMode(session.mode);
        setNewSessionMode(session.mode);
      }

      if (activeTab !== 'git' && activeTab !== 'preview') {
        setActiveTab('chat');
      }

      const provider = localStorage.getItem('selected-provider') || 'claude';
      if (provider === 'cursor') {
        sessionStorage.setItem('cursorSessionId', session.id);
      }

      if (isMobile) {
        const sessionProjectName = session.__projectName;
        const currentProjectName = selectedProject?.name;

        if (sessionProjectName !== currentProjectName) {
          setSidebarOpen(false);
        }
      }

      navigate(`/session/${session.id}`);
    },
    [activeTab, isMobile, navigate, selectedProject?.name],
  );

  const handleNewSession = useCallback(
    (project: Project, mode: SessionMode = 'research') => {
      setSelectedProject(project);
      setSelectedSession(null);
      setActiveTab('chat');
      persistNewSessionMode(mode);
      setNewSessionMode(mode);
      navigate('/');

      if (isMobile) {
        setSidebarOpen(false);
      }
    },
    [isMobile, navigate],
  );

  const handleStartWorkspaceQa = useCallback(
    (project: Project, prompt: string) => {
      setSelectedProject(project);
      setSelectedSession(null);
      setActiveTab('chat');
      persistNewSessionMode('workspace_qa');
      setNewSessionMode('workspace_qa');
      queueWorkspaceQaDraft(project.name, prompt);
      navigate('/');

      if (isMobile) {
        setSidebarOpen(false);
      }
    },
    [isMobile, navigate],
  );

  const handleProjectCreatedWithIntake = useCallback(
    (project: Project, options?: ProjectCreationOptions) => {
      setSelectedProject(project);
      setSelectedSession(null);
      setActiveTab('chat');
      setPendingAutoIntake(options?.autoIntake ?? null);
      setImportedProjectAnalysisPrompt(options?.importedProjectAnalysisPrompt ?? null);
      navigate('/');
      if (isMobile) setSidebarOpen(false);
    },
    [isMobile, navigate],
  );

  const clearPendingAutoIntake = useCallback(() => setPendingAutoIntake(null), []);
  const clearImportedProjectAnalysisPrompt = useCallback(() => setImportedProjectAnalysisPrompt(null), []);

  const handleOpenDashboard = useCallback(() => {
    setSelectedProject(null);
    setSelectedSession(null);
    setActiveTab('dashboard');
    navigate('/');

    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [isMobile, navigate]);

  const handleOpenSkills = useCallback(() => {
    setSelectedProject(null);
    setSelectedSession(null);
    setActiveTab('skills');
    navigate('/');

    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [isMobile, navigate]);

  const handleOpenBenchmark = useCallback(() => {
    setSelectedProject(null);
    setSelectedSession(null);
    setActiveTab('benchmark');
    navigate('/');

    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [isMobile, navigate]);

  const handleOpenNews = useCallback(() => {
    setSelectedProject(null);
    setSelectedSession(null);
    setActiveTab('news');
    navigate('/');

    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [isMobile, navigate]);


  const handleSessionDelete = useCallback(
    (sessionIdToDelete: string) => {
      if (selectedSession?.id === sessionIdToDelete) {
        setSelectedSession(null);
        navigate('/');
      }

      setProjects((prevProjects) =>
        prevProjects.map((project) => ({
          ...project,
          sessions: project.sessions?.filter((session) => session.id !== sessionIdToDelete) ?? [],
          sessionMeta: {
            ...project.sessionMeta,
            total: Math.max(0, (project.sessionMeta?.total as number | undefined ?? 0) - 1),
          },
        })),
      );
    },
    [navigate, selectedSession?.id],
  );

  const handleSidebarRefresh = useCallback(async () => {
    try {
      const response = await api.projects();
      const freshProjects = (await response.json()) as Project[];

      setProjects((prevProjects) =>
        projectsHaveChanges(prevProjects, freshProjects, true)
          ? withSelectedProjectPreserved(freshProjects, selectedProject)
          : prevProjects,
      );

      if (!selectedProject) {
        return;
      }

      const refreshedProject = freshProjects.find((project) => project.name === selectedProject.name);
      if (!refreshedProject) {
        return;
      }

      if (serialize(refreshedProject) !== serialize(selectedProject)) {
        setSelectedProject(refreshedProject);
      }

      if (!selectedSession) {
        return;
      }

      const refreshedSession = getProjectSessions(refreshedProject).find(
        (session) => session.id === selectedSession.id,
      );

      if (refreshedSession) {
        // Keep provider metadata stable when refreshed payload doesn't include __provider.
        const normalizedRefreshedSession =
          refreshedSession.__provider || !selectedSession.__provider
            ? refreshedSession
            : { ...refreshedSession, __provider: selectedSession.__provider };

        if (serialize(normalizedRefreshedSession) !== serialize(selectedSession)) {
          setSelectedSession(normalizedRefreshedSession);
        }
      }
    } catch (error) {
      console.error('Error refreshing sidebar:', error);
    }
  }, [selectedProject, selectedSession]);

  const handleProjectDelete = useCallback(
    (projectName: string) => {
      if (selectedProject?.name === projectName) {
        setSelectedProject(null);
        setSelectedSession(null);
        navigate('/');
      }

      setProjects((prevProjects) => prevProjects.filter((project) => project.name !== projectName));
    },
    [navigate, selectedProject?.name],
  );

  const sidebarSharedProps = useMemo(
    () => ({
      projects,
      selectedProject,
      selectedSession,
      onProjectSelect: handleProjectSelect,
      onSessionSelect: handleSessionSelect,
      onNewSession: handleNewSession,
      onSessionDelete: handleSessionDelete,
      onProjectDelete: handleProjectDelete,
      isLoading: isLoadingProjects,
      loadingProgress,
      onRefresh: handleSidebarRefresh,
      onShowSettings: () => setShowSettings(true),
      showSettings,
      settingsInitialTab,
      onCloseSettings: () => setShowSettings(false),
      isMobile,
      activeTab,
      onOpenDashboard: handleOpenDashboard,
      onOpenSkills: handleOpenSkills,
      onOpenNews: handleOpenNews,
      onOpenBenchmark: handleOpenBenchmark,
      onImportedProjectCreated: handleProjectCreatedWithIntake,
      importedProjectAnalysisPrompt,
      onDismissImportedProjectAnalysisPrompt: clearImportedProjectAnalysisPrompt,
      newSessionMode,
    }),
    [
      handleNewSession,
      handleProjectCreatedWithIntake,
      handleProjectDelete,
      handleProjectSelect,
      handleSessionDelete,
      handleSessionSelect,
      handleSidebarRefresh,
      isLoadingProjects,
      isMobile,
      loadingProgress,
      projects,
      activeTab,
      handleOpenDashboard,
      handleOpenSkills,
      handleOpenNews,
      importedProjectAnalysisPrompt,
      newSessionMode,
      settingsInitialTab,
      selectedProject,
      selectedSession,
      showSettings,
      clearImportedProjectAnalysisPrompt,
    ],
  );

  return {
    projects,
    selectedProject,
    selectedSession,
    activeTab,
    sidebarOpen,
    isLoadingProjects,
    loadingProgress,
    isInputFocused,
    showSettings,
    settingsInitialTab,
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
    handleNavigateToSession,
    handleOpenDashboard,
    handleOpenSkills,
    handleOpenNews,
    handleNewSession,
    handleStartWorkspaceQa,
    handleSessionDelete,
    handleProjectDelete,
    handleSidebarRefresh,
    pendingAutoIntake,
    handleProjectCreatedWithIntake,
    clearPendingAutoIntake,
    clearImportedProjectAnalysisPrompt,
  };
}
