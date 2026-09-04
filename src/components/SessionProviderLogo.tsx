import type { SessionProvider } from '../types/app';
import ClaudeLogo from './ClaudeLogo';
import CodexLogo from './CodexLogo';
import CursorLogo from './CursorLogo';
import GeminiLogo from './GeminiLogo';

type SessionProviderLogoProps = {
  provider?: SessionProvider | string | null;
  className?: string;
};

// Inline SVG icons for providers that don't have a dedicated Logo component
function OllamaIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="3" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" fill="none"/>
      <circle cx="8" cy="10" r="2" fill="currentColor" opacity="0.7"/>
      <circle cx="16" cy="10" r="2" fill="currentColor" opacity="0.7"/>
      <path d="M9 21h6M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  );
}

function LMStudioIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" strokeWidth="1.8" fill="none"/>
      <path d="M7 8h10M7 12h7M7 16h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
      <circle cx="18" cy="16" r="2" fill="currentColor" opacity="0.8"/>
    </svg>
  );
}

function GroqIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm0 4a6 6 0 1 1 0 12A6 6 0 0 1 12 6zm0 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z" opacity="0.9"/>
    </svg>
  );
}

function TogetherIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="8"  cy="12" r="3.5" stroke="currentColor" strokeWidth="1.8"/>
      <circle cx="16" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.8"/>
      <path d="M11.5 12h1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  );
}

function MistralIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <rect x="3"  y="4"  width="4" height="4" rx="0.5" opacity="1"/>
      <rect x="10" y="4"  width="4" height="4" rx="0.5" opacity="1"/>
      <rect x="17" y="4"  width="4" height="4" rx="0.5" opacity="1"/>
      <rect x="3"  y="10" width="4" height="4" rx="0.5" opacity="0.7"/>
      <rect x="10" y="10" width="4" height="4" rx="0.5" opacity="0.7"/>
      <rect x="3"  y="16" width="4" height="4" rx="0.5" opacity="0.4"/>
      <rect x="10" y="16" width="4" height="4" rx="0.5" opacity="0.4"/>
    </svg>
  );
}

function FireworksIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
      <circle cx="12" cy="12" r="3" fill="currentColor" opacity="0.8"/>
    </svg>
  );
}

function CustomEndpointIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

export default function SessionProviderLogo({
  provider = 'claude',
  className = 'w-5 h-5',
}: SessionProviderLogoProps) {
  switch (provider) {
    case 'cursor':             return <CursorLogo className={className} />;
    case 'codex':              return <CodexLogo  className={className} />;
    case 'gemini':             return <GeminiLogo className={className} />;
    case 'ollama':             return <OllamaIcon className={className} />;
    case 'lmstudio':           return <LMStudioIcon className={className} />;
    case 'groq':               return <GroqIcon className={className} />;
    case 'together':           return <TogetherIcon className={className} />;
    case 'mistral':            return <MistralIcon className={className} />;
    case 'fireworks':          return <FireworksIcon className={className} />;
    case 'openai-compatible':  return <CustomEndpointIcon className={className} />;
    case 'claude':
    default:                   return <ClaudeLogo className={className} />;
  }
}
