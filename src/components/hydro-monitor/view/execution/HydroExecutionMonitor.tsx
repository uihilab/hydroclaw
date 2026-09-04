import { useState, useEffect, useRef } from 'react';
import { Play, Square, RefreshCw, Terminal, Activity, AlertTriangle, Trash2, CheckCircle2 } from 'lucide-react';
import { authenticatedFetch } from '../../../../utils/api';

export const HydroExecutionMonitor = () => {
  const [skills, setSkills] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<string>('');
  const [payloadStr, setPayloadStr] = useState<string>('{\n  "dataDir": "/tmp/test"\n}');
  const [logs, setLogs] = useState<string[]>([]);
  const [activeStreamJob, setActiveStreamJob] = useState<string | null>(null);

  const logEndRef = useRef<HTMLDivElement>(null);

  const fetchSkills = async () => {
    try {
      const res = await authenticatedFetch('/api/hydro-fetch/skills');
      if (res.ok) {
        const data = await res.json();
        setSkills(data.skills || []);
        if (data.skills?.length > 0 && !selectedSkill) {
          setSelectedSkill(data.skills[0].id);
        }
      }
    } catch (e) {
      console.error('Failed to fetch skills', e);
    }
  };

  const fetchJobs = async () => {
    try {
      const res = await authenticatedFetch('/api/hydro-fetch/jobs');
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs || []);
      }
    } catch (e) {
      console.error('Failed to fetch jobs', e);
    }
  };

  useEffect(() => {
    fetchSkills();
    fetchJobs();
    const interval = setInterval(fetchJobs, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const addLog = (msg: string) => {
    setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  const handleRun = async () => {
    if (!selectedSkill) return;
    let payload = {};
    try {
      payload = JSON.parse(payloadStr);
    } catch (e) {
      alert('Invalid JSON payload');
      return;
    }

    setLogs([`>>> Starting skill: ${selectedSkill}`]);
    setActiveStreamJob('starting...');
    fetchJobs();

    try {
      const token = localStorage.getItem('auth_token') || '';
      const response = await fetch('/api/hydro-fetch/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          skillId: selectedSkill,
          projectPath: '/test-ui',
          payload
        })
      });

      if (!response.ok) {
        const err = await response.json();
        addLog(`ERROR: ${response.status} - ${err.error || JSON.stringify(err)}`);
        setActiveStreamJob(null);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No readable stream');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nl;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;

          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6);
            try {
              const ev = JSON.parse(dataStr);
              if (ev.type === 'job_started') {
                setActiveStreamJob(ev.jobId);
                addLog(`Job Started: ${ev.jobId} (PID: ${ev.pid})`);
                fetchJobs();
              } else if (ev.type === 'job_complete') {
                addLog(`Job Complete (Exit Code: ${ev.exitCode})`);
                setActiveStreamJob(null);
                fetchJobs();
              } else if (ev.type === 'job_error') {
                addLog(`Job Error: ${ev.message}`);
                setActiveStreamJob(null);
                fetchJobs();
              } else {
                addLog(JSON.stringify(ev));
              }
            } catch {
              addLog(dataStr);
            }
          } else {
            addLog(line);
          }
        }
      }
    } catch (e: any) {
      addLog(`Stream error: ${e.message}`);
      setActiveStreamJob(null);
    }
  };

  const handleAbort = async (jobId: string) => {
    try {
      const res = await authenticatedFetch(`/api/hydro-fetch/jobs/${jobId}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        addLog(`Sent SIGTERM to job ${jobId}`);
        fetchJobs();
      } else {
        const err = await res.json();
        addLog(`Failed to kill: ${err.error}`);
      }
    } catch (e: any) {
      addLog(`Kill error: ${e.message}`);
    }
  };

  return (
    <div className="flex gap-6 w-full h-full p-6 text-slate-800">
      
      {/* Left Panel: Job Launcher & Active Jobs */}
      <div className="w-1/3 flex flex-col gap-6">
        
        {/* Launcher */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-5 flex flex-col gap-4">
          <h2 className="font-bold text-lg flex items-center gap-2 text-slate-700">
            <Play className="w-5 h-5 text-sky-600" />
            Launch Compute Skill
          </h2>
          
          <div className="flex flex-col gap-1">
            <label className="text-sm font-semibold text-slate-600">Select Skill</label>
            <select 
              value={selectedSkill} 
              onChange={e => setSelectedSkill(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-slate-50 focus:ring-2 focus:ring-sky-500 outline-none"
            >
              {skills.map(s => (
                <option key={s.id} value={s.id}>{s.id} ({s.runtime})</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-semibold text-slate-600">JSON Payload</label>
            <textarea 
              value={payloadStr}
              onChange={e => setPayloadStr(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono bg-slate-50 h-32 focus:ring-2 focus:ring-sky-500 outline-none"
            />
          </div>

          <button 
            onClick={handleRun}
            disabled={!!activeStreamJob}
            className="mt-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold py-2 px-4 rounded-lg transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
          >
            {activeStreamJob ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {activeStreamJob ? 'Running...' : 'Run Skill'}
          </button>
        </div>

        {/* Active Jobs List */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-5 flex-1 flex flex-col overflow-hidden">
          <div className="flex justify-between items-center mb-4">
            <h2 className="font-bold text-lg flex items-center gap-2 text-slate-700">
              <Activity className="w-5 h-5 text-emerald-600" />
              Active Jobs
            </h2>
            <span className="text-xs font-bold px-2 py-1 bg-slate-100 rounded-full text-slate-600">
              {jobs.length} Running
            </span>
          </div>

          <div className="flex-1 overflow-y-auto pr-2 flex flex-col gap-3">
            {jobs.length === 0 ? (
              <div className="text-center text-slate-400 text-sm mt-10">No active compute jobs</div>
            ) : (
              jobs.map(job => (
                <div key={job.jobId} className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex flex-col gap-2">
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="font-bold text-sm text-slate-800">{job.skillId}</div>
                      <div className="text-xs text-slate-500 font-mono mt-1">PID: {job.pid} | {job.jobId.slice(0, 15)}...</div>
                    </div>
                    <button 
                      onClick={() => handleAbort(job.jobId)}
                      className="p-1.5 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded-md transition-colors"
                      title="Kill Job"
                    >
                      <Square className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

      </div>

      {/* Right Panel: Live Logs */}
      <div className="w-2/3 bg-slate-900 border border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden font-mono text-sm">
        <div className="shrink-0 bg-slate-950 px-4 py-3 flex items-center gap-2 border-b border-slate-800">
          <Terminal className="w-4 h-4 text-slate-400" />
          <span className="text-slate-300 font-semibold">Live Execution Logs {activeStreamJob && <span className="text-emerald-400 ml-2 animate-pulse">●</span>}</span>
        </div>
        
        <div className="flex-1 p-4 overflow-y-auto text-slate-300 flex flex-col gap-1.5 custom-scrollbar">
          {logs.length === 0 ? (
            <div className="text-slate-600 italic">No logs yet. Launch a skill to see output.</div>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="break-all whitespace-pre-wrap leading-relaxed">
                {log}
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
      
    </div>
  );
};
