import { useEffect, useState } from 'react';
import { GEMINI_MODELS } from '../../shared/modelConstants';
import { authenticatedFetch } from './api';

// The Antigravity CLI's own model catalog replaces HydroClaw's fixed Gemini list once it is read, so the picker
// offers the models this account can run (`agy models`, GET /api/cli/gemini/models).
let loading: Promise<boolean> | null = null;

export function loadLiveModels(): Promise<boolean> {
  loading ??= (async () => {
    try {
      const r = await authenticatedFetch('/api/cli/gemini/models');
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.models) || !j.models.length) return false;
      GEMINI_MODELS.OPTIONS.splice(0, GEMINI_MODELS.OPTIONS.length, ...j.models);
      if (j.default) GEMINI_MODELS.DEFAULT = j.default;
      return true;
    } catch {
      return false;
    }
  })();
  return loading;
}

/** Re-renders the caller once the live model lists have replaced the fixed ones. */
export function useLiveModels() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    loadLiveModels().then((changed) => { if (changed && live) setVersion((v) => v + 1); });
    return () => { live = false; };
  }, []);
}
