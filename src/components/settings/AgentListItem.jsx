import SessionProviderLogo from '../SessionProviderLogo';
import { useTranslation } from 'react-i18next';

const agentConfig = {
  claude:             { name: 'Claude',          color: 'blue'   },
  cursor:             { name: 'Cursor',          color: 'purple' },
  codex:              { name: 'Codex',           color: 'gray'   },
  gemini:             { name: 'Gemini CLI',      color: 'blue'   },
  // Local inference
  ollama:             { name: 'Ollama',          color: 'slate'  },
  lmstudio:           { name: 'LM Studio',       color: 'violet' },
  // Cloud API
  groq:               { name: 'Groq',            color: 'orange' },
  together:           { name: 'Together AI',     color: 'pink'   },
  mistral:            { name: 'Mistral',         color: 'amber'  },
  fireworks:          { name: 'Fireworks AI',    color: 'red'    },
  'openai-compatible':{ name: 'Custom Endpoint', color: 'teal'   },
};

const colorClasses = {
  blue:   { border: 'border-l-blue-500',   borderBottom: 'border-b-blue-500',   bg: 'bg-blue-50 dark:bg-blue-900/20',   dot: 'bg-blue-500'   },
  purple: { border: 'border-l-purple-500', borderBottom: 'border-b-purple-500', bg: 'bg-purple-50 dark:bg-purple-900/20', dot: 'bg-purple-500' },
  gray:   { border: 'border-l-gray-600',   borderBottom: 'border-b-gray-600',   bg: 'bg-gray-100 dark:bg-gray-800/50',  dot: 'bg-gray-600'   },
  slate:  { border: 'border-l-slate-500',  borderBottom: 'border-b-slate-500',  bg: 'bg-slate-50 dark:bg-slate-800/40', dot: 'bg-slate-500'  },
  violet: { border: 'border-l-violet-500', borderBottom: 'border-b-violet-500', bg: 'bg-violet-50 dark:bg-violet-900/20', dot: 'bg-violet-500' },
  orange: { border: 'border-l-orange-500', borderBottom: 'border-b-orange-500', bg: 'bg-orange-50 dark:bg-orange-900/20', dot: 'bg-orange-500' },
  pink:   { border: 'border-l-pink-500',   borderBottom: 'border-b-pink-500',   bg: 'bg-pink-50 dark:bg-pink-900/20',   dot: 'bg-pink-500'   },
  amber:  { border: 'border-l-amber-500',  borderBottom: 'border-b-amber-500',  bg: 'bg-amber-50 dark:bg-amber-900/20', dot: 'bg-amber-500'  },
  red:    { border: 'border-l-red-500',    borderBottom: 'border-b-red-500',    bg: 'bg-red-50 dark:bg-red-900/20',     dot: 'bg-red-500'    },
  teal:   { border: 'border-l-teal-500',   borderBottom: 'border-b-teal-500',   bg: 'bg-teal-50 dark:bg-teal-900/20',  dot: 'bg-teal-500'   },
};

export default function AgentListItem({ agentId, authStatus, isSelected, onClick, isMobile = false }) {
  const { t } = useTranslation('settings');
  const config = agentConfig[agentId] ?? { name: agentId, color: 'slate' };
  const colors = colorClasses[config.color] ?? colorClasses.slate;
  const cliMissing = authStatus?.cliAvailable === false;

  // Mobile: horizontal layout with bottom border
  if (isMobile) {
    return (
      <button
        onClick={onClick}
        className={`flex-1 text-center py-3 px-2 border-b-2 transition-colors ${
          isSelected
            ? `${colors.borderBottom} ${colors.bg}`
            : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800'
        }`}
      >
        <div className="flex flex-col items-center gap-1">
          <SessionProviderLogo provider={agentId} className="w-5 h-5" />
          <span className="text-xs font-medium text-foreground">{config.name}</span>
          {authStatus?.authenticated && (
            <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
          )}
          {cliMissing && (
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          )}
        </div>
      </button>
    );
  }

  // Desktop: vertical layout with left border
  return (
    <button
      onClick={onClick}
      className={`w-full text-left p-3 border-l-4 transition-colors ${
        isSelected
          ? `${colors.border} ${colors.bg}`
          : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800'
      }`}
    >
      <div className="flex items-center gap-2 mb-1">
        <SessionProviderLogo provider={agentId} className="w-4 h-4" />
        <span className="font-medium text-foreground">{config.name}</span>
      </div>
      <div className="text-xs text-muted-foreground pl-6">
        {authStatus?.loading ? (
          <span className="text-gray-400">{t('agents.authStatus.checking')}</span>
        ) : authStatus?.authenticated ? (
          <div className="flex items-center gap-1">
            <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
            <span className="truncate max-w-[120px]" title={authStatus.email}>
              {authStatus.email || t('agents.authStatus.connected')}
            </span>
          </div>
        ) : cliMissing ? (
          <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            <span>{t('agents.authStatus.installRequired')}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
            <span>{t('agents.authStatus.notConnected')}</span>
          </div>
        )}
      </div>
    </button>
  );
}
