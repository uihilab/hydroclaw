import { useCallback, useEffect, useState } from 'react';
import { useWebSocket } from '../contexts/WebSocketContext';
import { api } from '../utils/api';
import type { Project } from '../types/app';

// The study task list derived from the plan by server/utils/study.js
// (.pipeline/tasks/tasks.json), read through GET /api/hydro-plan/tasks.
export type StudyTask = {
  id: string | number;
  title: string;
  status: string;
  stage?: string;
  priority?: string;
  dependencies?: Array<string | number>;
  nextActionPrompt?: string;
  [key: string]: unknown;
};

// An agent turn can change the plan or its runs, so the list is re-read when one ends.
const REFRESH_ON = new Set(['claude-complete', 'codex-complete', 'gemini-complete', 'cursor-result']);

export function useStudyTasks(project: Project | null | undefined) {
  const projectPath = project?.fullPath || project?.path || '';
  const { latestMessage } = useWebSocket();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!projectPath) {
      setTasks([]);
      return;
    }
    setIsLoading(true);
    try {
      const response = await api.get(`/hydro-plan/tasks?projectPath=${encodeURIComponent(projectPath)}`);
      const data = response.ok ? await response.json() : null;
      setTasks(Array.isArray(data?.tasks) ? data.tasks : []);
    } catch {
      setTasks([]);
    } finally {
      setIsLoading(false);
    }
  }, [projectPath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (latestMessage?.type && REFRESH_ON.has(String(latestMessage.type))) void refresh();
  }, [latestMessage, refresh]);

  const nextTask = tasks.find((task) => task.status === 'in-progress')
    || tasks.find((task) => task.status === 'pending')
    || null;

  return { tasks, nextTask, isLoading, refresh };
}
