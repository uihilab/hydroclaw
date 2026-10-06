import React, { useEffect, useRef, useState } from 'react';
import { Activity, CheckCircle, AlertTriangle, Loader2, Clock, X, StopCircle, SkipForward } from 'lucide-react';

interface SwarmPanelProps {
  swarmId: string;
  projectName?: string;
  onClose: () => void;
}

interface SwarmTask {
  id: string;
  skill: string;
  status: 'pending' | 'running' | 'complete' | 'failed' | 'skipped';
  claims?: { passed: string[]; failed: string[]; valid: boolean } | null;
  output?: any;
  error?: string;
}

interface SwarmState {
  objective: string;
  status: 'running' | 'complete' | 'failed' | 'cancelled' | 'budget_exhausted';
  startedAt: string | null;
  budget: { maxWorkers: number; maxWallTimeMin: number };
  tasks: SwarmTask[];
  completedTasks: number;
  failedTasks: number;
  taskCount: number;
}

// Matches the real shapes returned by GET /api/hydro-swarm/:id/status and the
// SSE event types actually broadcast by server/routes/hydro-swarm.js
// (current_state/task_started/task_complete/task_failed/task_skipped/
// swarm_complete/budget_exhausted/error) — this used to assume a different,
// nonexistent contract (tasksComplete/elapsedSeconds/skillName/claimsPassed)
// and replaced its whole state on every message, so a partial event wiped
// out the task list.
export const SwarmPanel: React.FC<SwarmPanelProps> = ({ swarmId, projectName, onClose }) => {
  const [state, setState] = useState<SwarmState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const startedAtMs = useRef<number | null>(null);

  const upsertTask = (tasks: SwarmTask[], taskId: string, patch: Partial<SwarmTask>): SwarmTask[] => {
    const idx = tasks.findIndex(t => t.id === taskId);
    if (idx === -1) return [...tasks, { id: taskId, skill: patch.skill || taskId, status: 'pending', ...patch }];
    const next = [...tasks];
    next[idx] = { ...next[idx], ...patch };
    return next;
  };

  useEffect(() => {
    const token = localStorage.getItem('auth-token') || '';

    const fetchInitial = async () => {
      try {
        const res = await fetch(`/api/hydro-swarm/${swarmId}/status`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) throw new Error('Failed to fetch initial status');
        const data = await res.json();
        startedAtMs.current = data.startedAt ? new Date(data.startedAt).getTime() : Date.now();
        setState({
          objective: data.objective, status: data.status, startedAt: data.startedAt,
          budget: data.budget || { maxWorkers: 10, maxWallTimeMin: 60 },
          tasks: data.tasks || [],
          completedTasks: data.completedTasks || 0,
          failedTasks: data.failedTasks || 0,
          taskCount: data.taskCount || (data.tasks || []).length,
        });
        setLoading(false);
      } catch (err: any) {
        setError(err.message || 'Error connecting to swarm');
        setLoading(false);
      }
    };

    fetchInitial();

    // EventSource can't send an Authorization header, so the token travels as a
    // query param — server/middleware/auth.js's authenticateToken accepts both.
    const eventSource = new EventSource(`/api/hydro-swarm/${swarmId}/stream?token=${encodeURIComponent(token)}`);
    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        setState(prev => {
          const base: SwarmState = prev || {
            objective: '', status: 'running', startedAt: null,
            budget: { maxWorkers: 10, maxWallTimeMin: 60 }, tasks: [],
            completedTasks: 0, failedTasks: 0, taskCount: 0,
          };
          switch (data.type) {
            case 'current_state': {
              let tasks = base.tasks;
              for (const t of (data.tasks || [])) tasks = upsertTask(tasks, t.id, { skill: t.skill, status: t.status, claims: t.claims });
              return { ...base, status: data.status ?? base.status, tasks };
            }
            case 'task_started':
              return { ...base, tasks: upsertTask(base.tasks, data.taskId, { skill: data.skill, status: 'running' }) };
            case 'task_complete':
              return {
                ...base,
                tasks: upsertTask(base.tasks, data.taskId, { skill: data.skill, status: 'complete', claims: data.claims, output: data.output }),
                completedTasks: base.completedTasks + 1,
              };
            case 'task_failed':
              return {
                ...base,
                tasks: upsertTask(base.tasks, data.taskId, { skill: data.skill, status: 'failed', error: data.error }),
                failedTasks: base.failedTasks + 1,
              };
            case 'task_skipped':
              return { ...base, tasks: upsertTask(base.tasks, data.taskId, { status: 'skipped', error: data.reason }) };
            case 'budget_exhausted':
              return { ...base, status: 'budget_exhausted' };
            case 'swarm_complete':
              return { ...base, status: data.status, completedTasks: data.completedTasks, failedTasks: data.failedTasks, taskCount: data.totalTasks };
            case 'error':
              return { ...base, status: 'failed' };
            default:
              return base;
          }
        });
      } catch (e) {}
    };

    eventSource.onerror = () => {
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [swarmId]);

  // Server never sends elapsed time — compute it client-side from startedAt.
  useEffect(() => {
    if (!state || state.status !== 'running') return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [state?.status]);

  const handleKill = async () => {
    try {
      await fetch(`/api/hydro-swarm/${swarmId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` }
      });
    } catch (e) {
      console.error(e);
    }
  };

  if (loading) return <div className="p-4 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading swarm...</div>;
  if (error) return <div className="p-4 flex items-center justify-between border border-red-500/50 bg-red-500/10 rounded-lg m-4">
    <div className="text-red-500 text-sm">{error}</div>
    <button onClick={onClose}><X className="w-4 h-4" /></button>
  </div>;
  if (!state) return null;

  const elapsedSeconds = startedAtMs.current ? Math.max(0, Math.floor((now - startedAtMs.current) / 1000)) : 0;
  const maxWallTimeMin = state.budget?.maxWallTimeMin || 60;
  const progressPercent = Math.min(100, (elapsedSeconds / (maxWallTimeMin * 60)) * 100);
  const token = localStorage.getItem('auth-token') || '';

  return (
    <div className="bg-background border border-border rounded-lg shadow-lg flex flex-col w-full max-w-md overflow-hidden">
      <div className="flex items-center justify-between p-3 border-b border-border bg-muted/30">
        <div className="flex items-center gap-2 overflow-hidden">
          {state.status === 'running' && <Activity className="w-4 h-4 text-blue-500 animate-pulse flex-shrink-0" />}
          {state.status === 'complete' && <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />}
          {(state.status === 'failed' || state.status === 'budget_exhausted') && <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />}
          {state.status === 'cancelled' && <StopCircle className="w-4 h-4 text-gray-500 flex-shrink-0" />}
          <h3 className="text-sm font-semibold truncate" title={state.objective}>{state.objective || 'Swarm Task'}</h3>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground flex-shrink-0 ml-2">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 flex flex-col gap-3 max-h-[400px] overflow-y-auto">
        <div className="flex justify-between items-center text-xs text-muted-foreground">
          <span>{state.completedTasks} / {state.taskCount} tasks complete</span>
          <span className="font-mono">{Math.floor(elapsedSeconds / 60)}:{(elapsedSeconds % 60).toString().padStart(2, '0')}</span>
        </div>

        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-primary transition-all duration-500" style={{ width: `${progressPercent}%` }} />
        </div>

        <div className="flex flex-col gap-2 mt-2">
          {state.tasks?.map(task => {
            const outputFile: string | undefined = task.output?.output_file;
            const isImage = outputFile && /\.(png|jpe?g)$/i.test(outputFile);
            return (
              <div key={task.id} className="flex flex-col gap-2 text-sm p-2 rounded bg-muted/20 border border-border/50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 overflow-hidden">
                    {task.status === 'complete' ? (
                      task.claims && !task.claims.valid ? <AlertTriangle className="w-4 h-4 text-yellow-500 flex-shrink-0" /> : <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                    ) : task.status === 'running' ? (
                      <Loader2 className="w-4 h-4 text-blue-500 animate-spin flex-shrink-0" />
                    ) : task.status === 'failed' ? (
                      <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
                    ) : task.status === 'skipped' ? (
                      <SkipForward className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    )}
                    <span className="truncate">{task.skill}</span>
                  </div>
                  <span className="text-xs text-muted-foreground ml-2 flex-shrink-0">{task.id}</span>
                </div>
                {task.error && (
                  <div className="text-xs text-red-500 pl-6">{task.error}</div>
                )}
                {isImage && projectName && (
                  <img
                    src={`/api/projects/${encodeURIComponent(projectName)}/files/content?path=${encodeURIComponent(outputFile!)}&token=${encodeURIComponent(token)}`}
                    alt={outputFile}
                    className="w-full max-h-40 object-contain rounded border border-border/50 bg-background"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {state.status === 'running' && (
        <div className="p-2 border-t border-border bg-muted/10">
          <button onClick={handleKill} className="w-full flex justify-center items-center gap-2 py-1.5 text-sm text-red-500 hover:bg-red-500/10 rounded transition-colors">
            <StopCircle className="w-4 h-4" /> Cancel Swarm
          </button>
        </div>
      )}
    </div>
  );
};
