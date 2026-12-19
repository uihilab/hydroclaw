import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import SessionProviderLogo from '../../../SessionProviderLogo';
import { hasWorkflowPending } from '../../../../utils/workspaceQa';
import { CLAUDE_MODELS, CURSOR_MODELS, CODEX_MODELS, GEMINI_MODELS, OLLAMA_MODELS, GROQ_MODELS, TOGETHER_MODELS, MISTRAL_MODELS, FIREWORKS_MODELS, LMSTUDIO_MODELS, OPENAI_COMPAT_MODELS } from '../../../../../shared/modelConstants';
import type { ProjectSession, SessionMode, SessionProvider } from '../../../../types/app';
import type { ProviderAvailability } from '../../types/types';
import { Check } from 'lucide-react';
import { authenticatedFetch } from '../../../../utils/api';
import { useLiveModels } from '../../../../utils/liveModels';

interface ProviderSelectionEmptyStateProps {
  selectedSession: ProjectSession | null;
  currentSessionId: string | null;
  provider: SessionProvider;
  setProvider: (next: SessionProvider) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  claudeModel: string;
  setClaudeModel: (model: string) => void;
  cursorModel: string;
  setCursorModel: (model: string) => void;
  codexModel: string;
  setCodexModel: (model: string) => void;
  geminiModel: string;
  setGeminiModel: (model: string) => void;
  ollamaModel?: string;
  setOllamaModel?: (model: string) => void;
  groqModel?: string;
  setGroqModel?: (model: string) => void;
  togetherModel?: string;
  setTogetherModel?: (model: string) => void;
  mistralModel?: string;
  setMistralModel?: (model: string) => void;
  fireworksModel?: string;
  setFireworksModel?: (model: string) => void;
  lmstudioModel?: string;
  setLmstudioModel?: (model: string) => void;
  openaiCompatModel?: string;
  setOpenaiCompatModel?: (model: string) => void;
  openaiCompatBaseUrl?: string;
  setOpenaiCompatBaseUrl?: (baseUrl: string) => void;
  openaiCompatApiKey?: string;
  setOpenaiCompatApiKey?: (apiKey: string) => void;
  projectName: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  providerAvailability: Record<SessionProvider, ProviderAvailability>;
  newSessionMode: SessionMode;
  onNewSessionModeChange?: (mode: SessionMode) => void;
}

type ProviderDef = {
  id: SessionProvider;
  name: string;
  infoKey: string;
  accent: string;
  ring: string;
  check: string;
};

const PROVIDERS: ProviderDef[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    infoKey: 'providerSelection.providerInfo.anthropic',
    accent: 'border-primary',
    ring: 'ring-primary/15',
    check: 'bg-primary text-primary-foreground',
  },
  {
    id: 'gemini',
    name: 'Antigravity (Gemini)',
    infoKey: 'providerSelection.providerInfo.google',
    accent: 'border-blue-500 dark:border-blue-400',
    ring: 'ring-blue-500/15',
    check: 'bg-blue-500 text-white',
  },
  // Cursor temporarily hidden — will re-add when content is ready
  // {
  //   id: 'cursor',
  //   name: 'Cursor',
  //   infoKey: 'providerSelection.providerInfo.cursorEditor',
  //   accent: 'border-violet-500 dark:border-violet-400',
  //   ring: 'ring-violet-500/15',
  //   check: 'bg-violet-500 text-white',
  // },
  {
    id: 'codex',
    name: 'Codex',
    infoKey: 'providerSelection.providerInfo.openai',
    accent: 'border-emerald-600 dark:border-emerald-400',
    ring: 'ring-emerald-600/15',
    check: 'bg-emerald-600 dark:bg-emerald-500 text-white',
  },
  {
    id: 'ollama' as SessionProvider,
    name: 'Ollama',
    infoKey: 'providerSelection.providerInfo.ollama',
    accent: 'border-slate-500',
    ring: 'ring-slate-500/15',
    check: 'bg-slate-600 text-white',
  },
  {
    id: 'lmstudio' as SessionProvider,
    name: 'LM Studio',
    infoKey: 'providerSelection.providerInfo.lmstudio',
    accent: 'border-violet-500',
    ring: 'ring-violet-500/15',
    check: 'bg-violet-600 text-white',
  },
  {
    id: 'groq' as SessionProvider,
    name: 'Groq',
    infoKey: 'providerSelection.providerInfo.groq',
    accent: 'border-orange-500',
    ring: 'ring-orange-500/15',
    check: 'bg-orange-500 text-white',
  },
  {
    id: 'together' as SessionProvider,
    name: 'Together AI',
    infoKey: 'providerSelection.providerInfo.together',
    accent: 'border-pink-500',
    ring: 'ring-pink-500/15',
    check: 'bg-pink-500 text-white',
  },
  {
    id: 'mistral' as SessionProvider,
    name: 'Mistral',
    infoKey: 'providerSelection.providerInfo.mistral',
    accent: 'border-amber-500',
    ring: 'ring-amber-500/15',
    check: 'bg-amber-500 text-white',
  },
  {
    id: 'fireworks' as SessionProvider,
    name: 'Fireworks AI',
    infoKey: 'providerSelection.providerInfo.fireworks',
    accent: 'border-red-500',
    ring: 'ring-red-500/15',
    check: 'bg-red-500 text-white',
  },
  {
    id: 'openai-compatible' as SessionProvider,
    name: 'Custom Endpoint',
    infoKey: 'providerSelection.providerInfo.openaiCompatible',
    accent: 'border-teal-500',
    ring: 'ring-teal-500/15',
    check: 'bg-teal-500 text-white',
  },
];

function getModelConfig(p: SessionProvider) {
  if (p === 'claude') return CLAUDE_MODELS;
  if (p === 'codex') return CODEX_MODELS;
  if (p === 'gemini') return GEMINI_MODELS;
  if (p === 'cursor') return CURSOR_MODELS;
  if (p === 'ollama') return OLLAMA_MODELS;
  if (p === 'groq') return GROQ_MODELS;
  if (p === 'together') return TOGETHER_MODELS;
  if (p === 'mistral') return MISTRAL_MODELS;
  if (p === 'fireworks') return FIREWORKS_MODELS;
  if (p === 'lmstudio') return LMSTUDIO_MODELS;
  if (p === 'openai-compatible') return OPENAI_COMPAT_MODELS;
  return CLAUDE_MODELS;
}

function getModelValue(p: SessionProvider, props: any) {
  if (p === 'claude') return props.claudeModel;
  if (p === 'codex') return props.codexModel;
  if (p === 'gemini') return props.geminiModel;
  if (p === 'cursor') return props.cursorModel;
  if (p === 'ollama') return props.ollamaModel;
  if (p === 'groq') return props.groqModel;
  if (p === 'together') return props.togetherModel;
  if (p === 'mistral') return props.mistralModel;
  if (p === 'fireworks') return props.fireworksModel;
  if (p === 'lmstudio') return props.lmstudioModel;
  if (p === 'openai-compatible') return props.openaiCompatModel;
  return props.claudeModel;
}

export default function ProviderSelectionEmptyState({
  selectedSession,
  currentSessionId,
  provider,
  setProvider,
  textareaRef,
  claudeModel,
  setClaudeModel,
  cursorModel,
  setCursorModel,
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
  projectName,
  setInput,
  providerAvailability,
  newSessionMode,
  onNewSessionModeChange,
}: ProviderSelectionEmptyStateProps) {
  const { t } = useTranslation('chat');
  useLiveModels(); // the Antigravity CLI's own model catalog

  // If a workflow was launched from the Project Dashboard, skip the provider/mode
  // picker below — the queued prompt is dropped into the composer instead, so the
  // user reviews/edits it and sends it themselves. Read once per project on mount:
  // useChatComposerState clears the underlying flag as soon as it applies the draft,
  // so re-reading it on every render would flip this back to the picker mid-flow.
  const [skipPickerForWorkflow, setSkipPickerForWorkflow] = useState(() => hasWorkflowPending(projectName));
  useEffect(() => {
    setSkipPickerForWorkflow(hasWorkflowPending(projectName));
  }, [projectName]);

  const sessionModeChoices: Array<{ id: SessionMode; titleKey: string; descriptionKey: string }> = [
    {
      id: 'research',
      titleKey: 'session.mode.researchTitle',
      descriptionKey: 'session.mode.researchDescription',
    },
    {
      id: 'workspace_qa',
      titleKey: 'session.mode.workspaceQaTitle',
      descriptionKey: 'session.mode.workspaceQaDescription',
    },
  ];

  const selectProvider = (next: SessionProvider) => {
    if (providerAvailability[next]?.cliAvailable === false) {
      return;
    }

    setProvider(next);
    localStorage.setItem('selected-provider', next);
    setTimeout(() => textareaRef.current?.focus(), 100);
  };

  // This study's own agent (if one was chosen) and the default, for the "always use" choice.
  const [studyPin, setStudyPin] = useState<{ own: string | null; preferred: string | null }>({ own: null, preferred: null });
  useEffect(() => {
    if (!projectName) return undefined;
    let cancelled = false;
    authenticatedFetch(`/api/agent/preferences?project=${encodeURIComponent(projectName)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d) setStudyPin({ own: d.projects?.[projectName] || null, preferred: d.preferred || null }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [projectName]);

  const handleModelChange = (value: string) => {
    if (provider === 'claude') { setClaudeModel(value); localStorage.setItem('claude-model', value); }
    else if (provider === 'codex') { setCodexModel(value); localStorage.setItem('codex-model', value); }
    else if (provider === 'gemini') { setGeminiModel(value); localStorage.setItem('gemini-model', value); }
    else if (provider === 'cursor') { setCursorModel(value); localStorage.setItem('cursor-model', value); }
    else if (provider === 'ollama') { setOllamaModel?.(value); localStorage.setItem('ollama-model', value); }
    else if (provider === 'groq') { setGroqModel?.(value); localStorage.setItem('groq-model', value); }
    else if (provider === 'together') { setTogetherModel?.(value); localStorage.setItem('together-model', value); }
    else if (provider === 'mistral') { setMistralModel?.(value); localStorage.setItem('mistral-model', value); }
    else if (provider === 'fireworks') { setFireworksModel?.(value); localStorage.setItem('fireworks-model', value); }
    else if (provider === 'lmstudio') { setLmstudioModel?.(value); localStorage.setItem('lmstudio-model', value); }
    else if (provider === 'openai-compatible') { setOpenaiCompatModel?.(value); localStorage.setItem('openai-compat-model', value); }
  };

  const modelConfig = getModelConfig(provider);
  const currentModel = getModelValue(provider, { claudeModel, cursorModel, codexModel, geminiModel, ollamaModel, groqModel, togetherModel, mistralModel, fireworksModel, lmstudioModel, openaiCompatModel });

  const readyPromptKey =
    provider === 'claude'
      ? 'providerSelection.readyPrompt.claude'
      : provider === 'codex'
        ? 'providerSelection.readyPrompt.codex'
        : provider === 'gemini'
          ? 'providerSelection.readyPrompt.gemini'
          : provider === 'cursor'
            ? 'providerSelection.readyPrompt.cursor'
            : 'providerSelection.readyPrompt.default';

  if (!selectedSession && !currentSessionId && skipPickerForWorkflow) {
    return (
      <div className="flex items-center justify-center min-h-[56vh] px-4 py-8">
        <div className="text-center max-w-md">
          <p className="text-sm font-medium text-foreground mb-1.5">{t('providerSelection.workflowPending.title')}</p>
          <p className="text-xs text-muted-foreground leading-relaxed mb-3">{t('providerSelection.workflowPending.description')}</p>
          <div className="flex items-center justify-center gap-2">
            <SessionProviderLogo provider={provider} className="w-[14px] h-[14px] shrink-0" />
            <span className="text-[11px] text-muted-foreground">{t('providerSelection.selectModel')}</span>
            <select
              value={currentModel}
              onChange={(e) => handleModelChange(e.target.value)}
              className="bg-transparent pl-3 pr-6 py-1 text-[11px] font-medium border border-border/60 rounded-lg text-foreground cursor-pointer hover:bg-muted/40 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {modelConfig.OPTIONS.map(({ value, label }: { value: string; label: string }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
    );
  }

  const [savedEndpoint, setSavedEndpoint] = useState<{ label: string; model: string } | null>(null);
  const [overrideEndpoint, setOverrideEndpoint] = useState(false);
  useEffect(() => {
    if (provider !== 'openai-compatible') return;
    authenticatedFetch('/api/agent/endpoints').then((r) => (r.ok ? r.json() : null)).then((d) => {
      const ep = d?.endpoints?.find((e: { id: string }) => e.id === d.active);
      setSavedEndpoint(ep ? { label: ep.label || ep.id, model: ep.model } : null);
    }).catch(() => setSavedEndpoint(null));
  }, [provider]);

  if (!selectedSession && !currentSessionId) {
    return (
      <div className="hc-provider-pick flex items-center justify-center min-h-[56vh] px-4 py-8">
        <div className="w-full max-w-2xl">
          <div className="max-w-2xl mx-auto">
            <div className="max-w-xl mx-auto mt-4 sm:mt-6">
              <div className="text-center mb-3">
                <h2 className="text-[11px] sm:text-xs font-medium uppercase tracking-[0.22em] text-muted-foreground/75">
                  {t('providerSelection.title')}
                </h2>
              </div>

              <div className="hc-provider-grid flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 mb-3">
                {PROVIDERS.map((p) => {
                  const active = provider === p.id;
                  const unavailable = providerAvailability[p.id]?.cliAvailable === false;
                  const unavailableReason = providerAvailability[p.id]?.installHint
                    || t('providerSelection.installRequired', { provider: p.name });

                  return (
                    <button
                      key={p.id}
                      onClick={() => selectProvider(p.id)}
                      type="button"
                      disabled={unavailable}
                      title={unavailable ? unavailableReason : undefined}
                      className={`hc-provider
                        relative flex items-center justify-center gap-2 px-3 py-2
                        rounded-full border transition-all duration-150
                        ${unavailable
                          ? 'border-border/60 bg-muted/25 opacity-45 cursor-not-allowed grayscale'
                          : 'active:scale-[0.97]'
                        }
                        ${!unavailable && active
                          ? `${p.accent} ${p.ring} ring-1 bg-card/90 shadow-sm`
                          : !unavailable
                            ? 'border-border/70 bg-card/35 hover:bg-card/55 hover:border-border'
                            : ''
                        }
                      `}
                    >
                      <SessionProviderLogo
                        provider={p.id}
                        className={`w-[18px] h-[18px] shrink-0 transition-transform duration-150 ${active ? 'scale-105' : ''}`}
                      />
                      <div className="flex flex-col items-start text-left">
                        <p className="text-[11px] font-medium text-foreground leading-none">{p.name}</p>
                        {unavailable && (
                          <p className="text-[9px] text-muted-foreground leading-none mt-1">
                            {t('providerSelection.notInstalled')}
                          </p>
                        )}
                      </div>
                      {active && (
                        <div className={`absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full ${p.check} flex items-center justify-center shadow-sm`}>
                          <Check className="w-2 h-2" strokeWidth={3} />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              {projectName && (
                studyPin.preferred === provider && studyPin.own !== provider ? (
                  <p className="mb-3 text-center text-xs text-muted-foreground">This agent is your default (Settings → Agent).</p>
                ) : (
                  <label className="mb-3 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={studyPin.own === provider}
                      onChange={(e) => {
                        // A study's own agent is kept only when chosen here, never by picking an agent above.
                        const pin = e.target.checked && provider !== studyPin.preferred ? provider : null;
                        authenticatedFetch('/api/agent/preferences', { method: 'PUT', body: JSON.stringify({ project: projectName, provider: pin }) })
                          .then(() => { setStudyPin((sp) => ({ ...sp, own: pin })); window.dispatchEvent(new CustomEvent('hydroclaw:agent-preferences')); })
                          .catch(() => {});
                      }}
                    />
                    Always use this agent for this study
                  </label>
                )
              )}
              <p className="mb-3 text-center text-[11px] text-muted-foreground">
                This study keeps the provider you pick here. Settings → Agent sets the default for the others.
              </p>

              <div className={`transition-all duration-200 ${provider ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 pointer-events-none'}`}>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <span className="text-[11px] text-muted-foreground">{t('providerSelection.selectModel')}</span>
                  <div className="relative">
                    <select
                      value={currentModel}
                      onChange={(e) => handleModelChange(e.target.value)}
                      tabIndex={-1}
                      className="bg-transparent pl-3 pr-6 py-1 text-[11px] font-medium border border-border/60 rounded-lg text-foreground cursor-pointer hover:bg-muted/40 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      {modelConfig.OPTIONS.map(({ value, label }: { value: string; label: string }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-center text-[10px] text-muted-foreground/60">
                  {t(readyPromptKey, { model: currentModel })}
                </p>
                {newSessionMode === 'workspace_qa' && (
                  <p className="text-center text-[10px] text-muted-foreground/60 mt-1.5">
                    {t('session.mode.workspaceQaHint')}
                  </p>
                )}
                {provider === 'openai-compatible' && savedEndpoint && !overrideEndpoint && (
                  <div className="mt-3 border-l-2 border-primary pl-3 text-left text-[12px]">
                    <div className="text-foreground">Using the saved endpoint <span className="font-medium">{savedEndpoint.label}</span> <span className="font-mono text-muted-foreground">({savedEndpoint.model})</span></div>
                    <button type="button" onClick={() => setOverrideEndpoint(true)} className="mt-0.5 text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">Use another endpoint for this conversation</button>
                  </div>
                )}
                {provider === 'openai-compatible' && (!savedEndpoint || overrideEndpoint) && (
                  <div className="mt-3 p-3 rounded-xl border border-border/70 bg-card/50 space-y-2 text-left">
                    <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Custom Endpoint Configuration</p>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Base URL</label>
                      <input
                        type="text"
                        placeholder="http://localhost:8000/v1"
                        value={openaiCompatBaseUrl || ''}
                        onChange={e => { setOpenaiCompatBaseUrl?.(e.target.value); localStorage.setItem('openai-compat-baseurl', e.target.value); }}
                        className="w-full mt-1 px-2.5 py-1.5 text-xs font-mono border border-border/60 rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">API Key <span className="text-muted-foreground/60">(leave blank for local)</span></label>
                      <input
                        type="password"
                        placeholder="sk-..."
                        value={openaiCompatApiKey || ''}
                        onChange={e => { setOpenaiCompatApiKey?.(e.target.value); localStorage.setItem('openai-compat-apikey', e.target.value); }}
                        className="w-full mt-1 px-2.5 py-1.5 text-xs font-mono border border-border/60 rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Model name</label>
                      <input
                        type="text"
                        placeholder="model-id"
                        value={openaiCompatModel || ''}
                        onChange={e => { setOpenaiCompatModel?.(e.target.value); localStorage.setItem('openai-compat-model', e.target.value); }}
                        className="w-full mt-1 px-2.5 py-1.5 text-xs font-mono border border-border/60 rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (selectedSession) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center px-6 max-w-2xl">
          <div className="max-w-md mx-auto">
            <p className="text-lg font-semibold text-foreground mb-1.5">{t('session.continue.title')}</p>
            <p className="text-sm text-muted-foreground leading-relaxed">{t('session.continue.description')}</p>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
