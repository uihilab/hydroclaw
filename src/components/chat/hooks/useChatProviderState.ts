import { useCallback, useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '../../../utils/api';
import { CLAUDE_MODELS, CODEX_MODELS, CURSOR_MODELS, GEMINI_MODELS, OLLAMA_MODELS, GROQ_MODELS, TOGETHER_MODELS, MISTRAL_MODELS, FIREWORKS_MODELS, LMSTUDIO_MODELS, OPENAI_COMPAT_MODELS } from '../../../../shared/modelConstants';
import type { PendingPermissionRequest, PermissionMode, Provider } from '../types/types';
import type { ProjectSession, SessionProvider } from '../../../types/app';

interface UseChatProviderStateArgs {
  selectedSession: ProjectSession | null;
  projectName?: string;
}

export function useChatProviderState({ selectedSession, projectName }: UseChatProviderStateArgs) {
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('default');
  const [pendingPermissionRequests, setPendingPermissionRequests] = useState<PendingPermissionRequest[]>([]);
  const [provider, setProvider] = useState<SessionProvider>(() => {
    return (localStorage.getItem('selected-provider') as SessionProvider) || 'claude';
  });
  const [cursorModel, setCursorModel] = useState<string>(() => {
    return localStorage.getItem('cursor-model') || CURSOR_MODELS.DEFAULT;
  });
  const [claudeModel, setClaudeModel] = useState<string>(() => {
    return localStorage.getItem('claude-model') || CLAUDE_MODELS.DEFAULT;
  });
  const [codexModel, setCodexModel] = useState<string>(() => {
    return localStorage.getItem('codex-model') || CODEX_MODELS.DEFAULT;
  });
  const [geminiModel, setGeminiModel] = useState<string>(() => {
    return localStorage.getItem('gemini-model') || GEMINI_MODELS.DEFAULT;
  });
  const [ollamaModel, setOllamaModel] = useState<string>(() =>
    localStorage.getItem('ollama-model') || OLLAMA_MODELS.DEFAULT
  );
  const [groqModel, setGroqModel] = useState<string>(() =>
    localStorage.getItem('groq-model') || GROQ_MODELS.DEFAULT
  );
  const [togetherModel, setTogetherModel] = useState<string>(() =>
    localStorage.getItem('together-model') || TOGETHER_MODELS.DEFAULT
  );
  const [mistralModel, setMistralModel] = useState<string>(() =>
    localStorage.getItem('mistral-model') || MISTRAL_MODELS.DEFAULT
  );
  const [fireworksModel, setFireworksModel] = useState<string>(() =>
    localStorage.getItem('fireworks-model') || FIREWORKS_MODELS.DEFAULT
  );
  const [lmstudioModel, setLmstudioModel] = useState<string>(() =>
    localStorage.getItem('lmstudio-model') || LMSTUDIO_MODELS.DEFAULT
  );
  const [openaiCompatModel, setOpenaiCompatModel] = useState<string>(() =>
    localStorage.getItem('openai-compat-model') || OPENAI_COMPAT_MODELS.DEFAULT
  );
  const [openaiCompatBaseUrl, setOpenaiCompatBaseUrl] = useState<string>(() =>
    localStorage.getItem('openai-compat-baseurl') || ''
  );
  const [openaiCompatApiKey, setOpenaiCompatApiKey] = useState<string>(() =>
    localStorage.getItem('openai-compat-apikey') || ''
  );

  const lastProviderRef = useRef(provider);

  const getProviderPermissionModes = useCallback((p: SessionProvider): PermissionMode[] => {
    return p === 'codex'
      ? ['default', 'acceptEdits', 'bypassPermissions']
      : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
  }, []);

  const getProviderModeStorageKey = useCallback((p: SessionProvider) => `permissionMode-provider-${p}`, []);

  useEffect(() => {
    const validModes = getProviderPermissionModes(provider);
    const providerMode = localStorage.getItem(getProviderModeStorageKey(provider));
    const defaultMode: PermissionMode = validModes.includes((providerMode as PermissionMode))
      ? (providerMode as PermissionMode)
      : 'default';

    if (!selectedSession?.id) {
      setPermissionMode(defaultMode);
      return;
    }

    const savedMode = localStorage.getItem(`permissionMode-${selectedSession.id}`);
    if (savedMode && validModes.includes(savedMode as PermissionMode)) {
      setPermissionMode(savedMode as PermissionMode);
    } else {
      setPermissionMode(defaultMode);
    }
  }, [selectedSession?.id, provider, getProviderPermissionModes, getProviderModeStorageKey]);

  // A new conversation starts with the study's own provider, else the one
  // preferred in Settings → Agent; a change there reaches open studies.
  useEffect(() => {
    if (selectedSession?.__provider) return undefined;
    let cancelled = false;
    const load = () => {
      authenticatedFetch(`/api/agent/preferences?project=${encodeURIComponent(projectName || '')}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d?.provider) return;
          setProvider(d.provider as SessionProvider);
          localStorage.setItem('selected-provider', d.provider);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('hydroclaw:agent-preferences', load);
    return () => {
      cancelled = true;
      window.removeEventListener('hydroclaw:agent-preferences', load);
    };
  }, [projectName, selectedSession?.__provider]);

  useEffect(() => {
    if (!selectedSession?.__provider || selectedSession.__provider === provider) {
      return;
    }

    setProvider(selectedSession.__provider);
    localStorage.setItem('selected-provider', selectedSession.__provider);
  }, [provider, selectedSession]);

  useEffect(() => {
    if (lastProviderRef.current === provider) {
      return;
    }
    setPendingPermissionRequests([]);
    lastProviderRef.current = provider;
  }, [provider]);

  useEffect(() => {
    setPendingPermissionRequests((previous) =>
      previous.filter((request) => !request.sessionId || request.sessionId === selectedSession?.id),
    );
  }, [selectedSession?.id]);

  useEffect(() => {
    if (provider !== 'cursor') {
      return;
    }

    authenticatedFetch('/api/cursor/config')
      .then((response) => response.json())
      .then((data) => {
        if (!data.success || !data.config?.model?.modelId) {
          return;
        }

        const modelId = data.config.model.modelId as string;
        if (!localStorage.getItem('cursor-model')) {
          setCursorModel(modelId);
        }
      })
      .catch((error) => {
        console.error('Error loading Cursor config:', error);
      });
  }, [provider]);

  const cyclePermissionMode = useCallback(() => {
    const modes = getProviderPermissionModes(provider);

    const currentIndex = modes.indexOf(permissionMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    const nextMode = modes[nextIndex];
    setPermissionMode(nextMode);
    localStorage.setItem(getProviderModeStorageKey(provider), nextMode);

    if (selectedSession?.id) {
      localStorage.setItem(`permissionMode-${selectedSession.id}`, nextMode);
    }
  }, [permissionMode, provider, selectedSession?.id, getProviderPermissionModes, getProviderModeStorageKey]);

  return {
    provider,
    setProvider,
    cursorModel,
    setCursorModel,
    claudeModel,
    setClaudeModel,
    codexModel,
    setCodexModel,
    geminiModel,
    setGeminiModel,
    ollamaModel,
    setOllamaModel,
    groqModel,
    setGroqModel,
    togetherModel,
    setTogetherModel,
    mistralModel,
    setMistralModel,
    fireworksModel,
    setFireworksModel,
    lmstudioModel,
    setLmstudioModel,
    openaiCompatModel,
    setOpenaiCompatModel,
    openaiCompatBaseUrl,
    setOpenaiCompatBaseUrl,
    openaiCompatApiKey,
    setOpenaiCompatApiKey,
    permissionMode,
    setPermissionMode,
    pendingPermissionRequests,
    setPendingPermissionRequests,
    cyclePermissionMode,
  };
}
