import { useEffect, useRef, useState } from 'react';
import { api } from '../../utils/api';
import type { Project } from '../../types/app';

// A study's name, renamed in place: Enter or leaving the field saves, Escape
// cancels, and an empty name returns to the folder's name. The name is the
// display name only; the study's folder is not moved.

export async function renameStudy(project: Project, name: string): Promise<string | null> {
  const next = name.trim();
  if (next === (project.displayName || '').trim()) return null;
  const r = await api.renameProject(project.name, next);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    return body.error || 'Could not rename the study';
  }
  await (window as any).refreshProjects?.();
  return null;
}

export function StudyNameInput({ project, onDone, className = '' }: {
  project: Project; onDone: (error: string | null) => void; className?: string;
}) {
  const [draft, setDraft] = useState(project.displayName || '');
  const input = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const finish = async (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    onDone(save ? await renameStudy(project, draft).catch((e) => (e as Error).message) : null);
  };
  return (
    <input ref={input} value={draft} aria-label="Study name" maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); void finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); void finish(false); }
      }}
      onBlur={() => void finish(true)}
      className={`min-w-0 rounded-sm border border-primary bg-background px-1.5 py-0.5 text-foreground outline-none ${className}`} />
  );
}
