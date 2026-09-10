import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle, AlertTriangle, Loader2, Clock, X, StopCircle } from 'lucide-react';

interface SwarmPanelProps {
  swarmId: string;
  onClose: () => void;
}

interface SwarmTask {
  id: string;
  skillName: string;
  status: 'pending' | 'running' | 'complete' | 'failed';
  claimsPassed?: boolean;
}

interface SwarmState {
  objective: string;
  status: 'running' | 'complete' | 'failed' | 'cancelled';
  tasksComplete: number;
  tasksTotal: number;
  tasks: SwarmTask[];
  elapsedSeconds: number;
  maxWallTimeMinutes: number;
}

export const SwarmPanel: React.FC<SwarmPanelProps> = ({ swarmId, onClose }) => {
  const [state, setState] = useState<SwarmState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchInitial = async () => {
      try {
        const res = await fetch(`/api/hydro-swarm/${swarmId}/status`, {
          headers: { 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` }
        });
        if (!res.ok) throw new Error('Failed to fetch initial status');
        const data = await res.json();
        setState(data);
        setLoading(false);
      } catch (err: any) {
        setError(err.message || 'Error connecting to swarm');
        setLoading(false);
      }
    };

    fetchInitial();

    // EventSource can't send an Authorization header, so the token travels as a
    // query param — server/middleware/auth.js's authenticateToken accepts both.
    const token = localStorage.getItem('auth-token') || '';
    const eventSource = new EventSource(`/api/hydro-swarm/${swarmId}/stream?token=${encodeURIComponent(token)}`);
    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        setState(data);
      } catch (e) {}
    };

    eventSource.onerror = () => {
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [swarmId]);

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

  const progressPercent = state.maxWallTimeMinutes ? Math.min(100, (state.elapsedSeconds / (state.maxWallTimeMinutes * 60)) * 100) : 0;

  return (
    <div className="bg-background border border-border rounded-lg shadow-lg flex flex-col w-full max-w-md overflow-hidden">
      <div className="flex items-center justify-between p-3 border-b border-border bg-muted/30">
        <div className="flex items-center gap-2 overflow-hidden">
          {state.status === 'running' && <Activity className="w-4 h-4 text-blue-500 animate-pulse flex-shrink-0" />}
          {state.status === 'complete' && <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />}
          {state.status === 'failed' && <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />}
          {state.status === 'cancelled' && <StopCircle className="w-4 h-4 text-gray-500 flex-shrink-0" />}
          <h3 className="text-sm font-semibold truncate" title={state.objective}>{state.objective || 'Swarm Task'}</h3>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground flex-shrink-0 ml-2">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 flex flex-col gap-3 max-h-[300px] overflow-y-auto">
        <div className="flex justify-between items-center text-xs text-muted-foreground">
          <span>{state.tasksComplete} / {state.tasksTotal} tasks complete</span>
          <span className="font-mono">{Math.floor(state.elapsedSeconds / 60)}:{(state.elapsedSeconds % 60).toString().padStart(2, '0')}</span>
        </div>

        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-primary transition-all duration-500" style={{ width: `${progressPercent}%` }} />
        </div>

        <div className="flex flex-col gap-2 mt-2">
          {state.tasks?.map(task => (
            <div key={task.id} className="flex items-center justify-between text-sm p-2 rounded bg-muted/20 border border-border/50">
              <div className="flex items-center gap-2 overflow-hidden">
                {task.status === 'complete' ? (
                  task.claimsPassed === false ? <AlertTriangle className="w-4 h-4 text-yellow-500 flex-shrink-0" /> : <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                ) : task.status === 'running' ? (
                  <Loader2 className="w-4 h-4 text-blue-500 animate-spin flex-shrink-0" />
                ) : task.status === 'failed' ? (
                  <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 text-gray-400 flex-shrink-0" />
                )}
                <span className="truncate">{task.skillName}</span>
              </div>
              <span className="text-xs text-muted-foreground ml-2 flex-shrink-0">{task.id}</span>
            </div>
          ))}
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
