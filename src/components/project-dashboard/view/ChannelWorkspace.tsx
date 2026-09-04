import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Hash, Send, Code, Play, Square, ChevronRight, Terminal, Cpu, BookOpen, Database, FlaskConical } from 'lucide-react';
import type { Project } from '../../../types/app';
import { authenticatedFetch } from '../../../utils/api';
import { useWebSocket } from '../../../contexts/WebSocketContext';

// ----------------------------------------------------------------
// Types
// ----------------------------------------------------------------
type Channel = 'agent-chat' | 'execution-logs' | 'system';

type MessageRole = 'user' | 'assistant' | 'system' | 'tool' | 'error';

interface ChannelMessage {
  id: string;
  channel: Channel;
  role: MessageRole;
  content: string;
  timestamp: string;
  isStreaming?: boolean;
  toolName?: string;
  exitCode?: number;
}

type AgentRole = 'research' | 'pipeline' | 'forecast' | 'grant';
type AgentProvider = 'claude' | 'gemini';

interface SessionState {
  channelSessionId: string | null;
  claudeSessionId: string | null;
  isStreaming: boolean;
  isExecuting: boolean;
  pendingApproval: { requestId: string; toolName: string; input: any } | null;
}

// ----------------------------------------------------------------
// Constants
// ----------------------------------------------------------------
const ROLES: { id: AgentRole; label: string; icon: React.ElementType; description: string; skills: string[] }[] = [
  {
    id: 'research',
    label: 'Research Assistant',
    icon: BookOpen,
    description: 'Analysis, drought indices, precipitation evaluation, scientific writing',
    skills: ['hydro-precip-evaluation', 'hydro-drought-spi', 'hydro-paper-writing', 'hydro-analysis-replication'],
  },
  {
    id: 'pipeline',
    label: 'Data Pipeline',
    icon: Database,
    description: 'Dataset ingestion, ETL pipelines, hydro-data routes',
    skills: ['hydro-pipeline-planner', 'data-processing', 'dataset-discovery'],
  },
  {
    id: 'forecast',
    label: 'Forecast Modeler',
    icon: FlaskConical,
    description: 'ML forecasting, precipitation intercomparison, model evaluation',
    skills: ['piml-forecasting', 'precip-intercomparison'],
  },
  {
    id: 'grant',
    label: 'Grant Writer',
    icon: Cpu,
    description: 'Research grants, funding proposals, academic writing',
    skills: ['research-grants', 'academic-researcher', 'scientific-writing'],
  },
];

const CHANNELS: { id: Channel; label: string; icon: React.ElementType }[] = [
  { id: 'agent-chat', label: 'Agent Chat', icon: Hash },
  { id: 'execution-logs', label: 'Execution Logs', icon: Terminal },
  { id: 'system', label: 'System', icon: Cpu },
];

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function now() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ----------------------------------------------------------------
// Main Component
// ----------------------------------------------------------------
type ChannelWorkspaceProps = {
  project: Project | null;
};

export default function ChannelWorkspace({ project }: ChannelWorkspaceProps) {
  const { latestMessage } = useWebSocket();

  // Session
  const [session, setSession] = useState<SessionState>({
    channelSessionId: null,
    claudeSessionId: null,
    isStreaming: false,
    isExecuting: false,
    pendingApproval: null,
  });

  // UI state
  const [activeChannel, setActiveChannel] = useState<Channel>('agent-chat');
  const [selectedRole, setSelectedRole] = useState<AgentRole>('research');
  const [selectedProvider, setSelectedProvider] = useState<AgentProvider>('claude');
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [input, setInput] = useState('');
  const [codeContent, setCodeContent] = useState('# Write Python/bash commands to execute in the project directory\n\nimport os\nprint(os.getcwd())\n');
  const [startError, setStartError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const streamingIdRef = useRef<string | null>(null);

  // ----------------------------------------------------------------
  // Auto-scroll
  // ----------------------------------------------------------------
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ----------------------------------------------------------------
  // Add message helpers
  // ----------------------------------------------------------------
  const addMessage = useCallback((msg: Omit<ChannelMessage, 'id' | 'timestamp'>) => {
    setMessages(prev => [...prev, { ...msg, id: uid(), timestamp: now() }]);
  }, []);

  const appendToStreaming = useCallback((content: string) => {
    setMessages(prev => {
      const id = streamingIdRef.current;
      if (!id) return prev;
      return prev.map(m => m.id === id ? { ...m, content: m.content + content } : m);
    });
  }, []);

  const finalizeStreaming = useCallback(() => {
    setMessages(prev => {
      const id = streamingIdRef.current;
      if (!id) return prev;
      return prev.map(m => m.id === id ? { ...m, isStreaming: false } : m);
    });
    streamingIdRef.current = null;
    setSession(s => ({ ...s, isStreaming: false }));
  }, []);

  // ----------------------------------------------------------------
  // Start session on mount or project/role change
  // ----------------------------------------------------------------
  const startSession = useCallback(async () => {
    if (!project?.path) return;
    setStartError(null);

    addMessage({
      channel: 'system',
      role: 'system',
      content: `Starting ${ROLES.find(r => r.id === selectedRole)?.label} session for project: ${project.name}`,
    });

    try {
      const res = await authenticatedFetch('/api/channel-sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectPath: project.path,
          role: selectedRole,
          provider: selectedProvider,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(err || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setSession(s => ({ ...s, channelSessionId: data.channelSessionId }));

      addMessage({
        channel: 'system',
        role: 'system',
        content: `Connected. Session ID: ${data.channelSessionId}. The agent has access to: ${ROLES.find(r => r.id === selectedRole)?.skills.join(', ')}.`,
      });
      setActiveChannel('agent-chat');
    } catch (e: any) {
      setStartError(e.message);
      addMessage({
        channel: 'system',
        role: 'error',
        content: `Failed to start session: ${e.message}`,
      });
    }
  }, [project, selectedRole, selectedProvider, addMessage]);

  useEffect(() => {
    setMessages([]);
    setSession({ channelSessionId: null, claudeSessionId: null, isStreaming: false, isExecuting: false, pendingApproval: null });
    if (project?.path) {
      startSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.path, selectedRole, selectedProvider]);

  // ----------------------------------------------------------------
  // WebSocket message handler
  // ----------------------------------------------------------------
  useEffect(() => {
    if (!latestMessage || !session.channelSessionId) return;
    const msg = latestMessage;
    if (msg.channelSessionId && msg.channelSessionId !== session.channelSessionId) return;

    switch (msg.type) {
      case 'session-created': {
        setSession(s => ({ ...s, claudeSessionId: msg.sessionId || null }));
        break;
      }

      case 'claude-response': {
        // Accumulate streaming text
        const text: string =
          typeof msg.message === 'string'
            ? msg.message
            : msg.message?.content?.find?.((b: any) => b.type === 'text')?.text || '';

        if (!text) break;

        if (!streamingIdRef.current) {
          const newId = uid();
          streamingIdRef.current = newId;
          setSession(s => ({ ...s, isStreaming: true }));
          setMessages(prev => [
            ...prev,
            { id: newId, channel: 'agent-chat', role: 'assistant', content: text, timestamp: now(), isStreaming: true },
          ]);
          setActiveChannel('agent-chat');
        } else {
          appendToStreaming(text);
        }
        break;
      }

      case 'claude-complete': {
        finalizeStreaming();
        break;
      }

      case 'claude-error': {
        finalizeStreaming();
        addMessage({
          channel: 'agent-chat',
          role: 'error',
          content: `Agent error: ${msg.error || 'Unknown error'}`,
        });
        break;
      }

      case 'claude-permission-request': {
        setSession(s => ({
          ...s,
          isStreaming: false,
          pendingApproval: { requestId: msg.requestId, toolName: msg.toolName, input: msg.input },
        }));
        addMessage({
          channel: 'agent-chat',
          role: 'tool',
          content: `Tool request: ${msg.toolName}\n${JSON.stringify(msg.input, null, 2)}`,
          toolName: msg.toolName,
        });
        break;
      }

      case 'claude-permission-cancelled': {
        setSession(s => ({ ...s, pendingApproval: null, isStreaming: false }));
        addMessage({ channel: 'system', role: 'system', content: 'Tool permission request cancelled.' });
        break;
      }

      case 'channel_exec_output': {
        setActiveChannel('execution-logs');
        if (!streamingIdRef.current) {
          const newId = uid();
          streamingIdRef.current = newId;
          setMessages(prev => [
            ...prev,
            { id: newId, channel: 'execution-logs', role: msg.stream === 'stderr' ? 'error' : 'assistant', content: msg.data, timestamp: now(), isStreaming: true },
          ]);
        } else {
          appendToStreaming(msg.data);
        }
        break;
      }

      case 'channel_exec_complete': {
        finalizeStreaming();
        setSession(s => ({ ...s, isExecuting: false }));
        addMessage({
          channel: 'execution-logs',
          role: msg.exitCode === 0 ? 'system' : 'error',
          content: `Process exited with code ${msg.exitCode}`,
          exitCode: msg.exitCode,
        });
        break;
      }
    }
  }, [latestMessage, session.channelSessionId, appendToStreaming, finalizeStreaming, addMessage]);

  // ----------------------------------------------------------------
  // Send chat message
  // ----------------------------------------------------------------
  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !session.channelSessionId || session.isStreaming) return;

    setInput('');
    addMessage({ channel: 'agent-chat', role: 'user', content: text });
    setActiveChannel('agent-chat');

    try {
      const res = await authenticatedFetch('/api/channel-sessions/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelSessionId: session.channelSessionId,
          message: text,
          sessionId: session.claudeSessionId,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e: any) {
      addMessage({ channel: 'agent-chat', role: 'error', content: `Send failed: ${e.message}` });
      setSession(s => ({ ...s, isStreaming: false }));
    }
  }, [input, session, addMessage]);

  // ----------------------------------------------------------------
  // Execute code
  // ----------------------------------------------------------------
  const handleExecute = useCallback(async () => {
    if (!codeContent.trim() || !session.channelSessionId || session.isExecuting) return;
    if (!project?.path) return;

    setSession(s => ({ ...s, isExecuting: true }));
    setActiveChannel('execution-logs');
    addMessage({ channel: 'execution-logs', role: 'system', content: `Running command in ${project.path}` });

    try {
      const res = await authenticatedFetch('/api/channel-sessions/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelSessionId: session.channelSessionId,
          command: codeContent.trim(),
          projectPath: project.path,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e: any) {
      addMessage({ channel: 'execution-logs', role: 'error', content: `Execute failed: ${e.message}` });
      setSession(s => ({ ...s, isExecuting: false }));
    }
  }, [codeContent, session, project, addMessage]);

  // ----------------------------------------------------------------
  // Abort
  // ----------------------------------------------------------------
  const handleAbort = useCallback(async () => {
    if (!session.channelSessionId) return;
    try {
      await authenticatedFetch('/api/channel-sessions/abort', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelSessionId: session.channelSessionId, claudeSessionId: session.claudeSessionId }),
      });
    } catch {}
    finalizeStreaming();
    setSession(s => ({ ...s, isStreaming: false, isExecuting: false }));
    addMessage({ channel: 'system', role: 'system', content: 'Session aborted.' });
  }, [session, finalizeStreaming, addMessage]);

  // ----------------------------------------------------------------
  // Resolve tool approval
  // ----------------------------------------------------------------
  const handleApproval = useCallback(async (decision: 'approve' | 'deny') => {
    if (!session.pendingApproval) return;
    const { requestId } = session.pendingApproval;
    setSession(s => ({ ...s, pendingApproval: null }));
    try {
      await authenticatedFetch('/api/notifications/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, decision }),
      });
    } catch {}
  }, [session.pendingApproval]);

  // ----------------------------------------------------------------
  // Filtered messages for active channel
  // ----------------------------------------------------------------
  const visibleMessages = messages.filter(m => m.channel === activeChannel);
  const unreadCounts: Record<Channel, number> = {
    'agent-chat': messages.filter(m => m.channel === 'agent-chat' && activeChannel !== 'agent-chat').length,
    'execution-logs': messages.filter(m => m.channel === 'execution-logs' && activeChannel !== 'execution-logs').length,
    'system': messages.filter(m => m.channel === 'system' && activeChannel !== 'system').length,
  };

  // ----------------------------------------------------------------
  // Render
  // ----------------------------------------------------------------
  const activeRole = ROLES.find(r => r.id === selectedRole)!;

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%', fontFamily: 'inherit', background: '#0f172a', color: '#e2e8f0', overflow: 'hidden' }}>

      {/* Left Sidebar */}
      <div style={{ width: '220px', background: '#1e293b', borderRight: '1px solid #334155', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>

        {/* Project Header */}
        <div style={{ padding: '16px', borderBottom: '1px solid #334155' }}>
          <div style={{ fontWeight: 700, fontSize: '14px', color: '#f1f5f9', marginBottom: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project?.name || 'No Project'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#64748b' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: session.channelSessionId ? '#22c55e' : startError ? '#ef4444' : '#f59e0b', display: 'inline-block', flexShrink: 0 }} />
            {session.channelSessionId ? 'Connected' : startError ? 'Error' : 'Connecting...'}
          </div>
        </div>

        {/* Role Selector */}
        <div style={{ padding: '12px', borderBottom: '1px solid #334155' }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>Agent Role</div>
          {ROLES.map(role => {
            const Icon = role.icon;
            const active = selectedRole === role.id;
            return (
              <button
                key={role.id}
                onClick={() => setSelectedRole(role.id)}
                title={role.description}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '7px 8px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                  marginBottom: '2px', fontSize: '12px', fontWeight: active ? 600 : 400,
                  background: active ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                  color: active ? '#38bdf8' : '#94a3b8',
                  textAlign: 'left',
                }}
              >
                <Icon size={13} style={{ flexShrink: 0 }} />
                {role.label}
              </button>
            );
          })}
        </div>

        {/* Provider Selector */}
        <div style={{ padding: '12px', borderBottom: '1px solid #334155' }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>Provider</div>
          {(['claude', 'gemini'] as AgentProvider[]).map(p => (
            <button
              key={p}
              onClick={() => setSelectedProvider(p)}
              style={{
                width: '100%', padding: '6px 8px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                marginBottom: '2px', fontSize: '12px', textAlign: 'left',
                background: selectedProvider === p ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                color: selectedProvider === p ? '#38bdf8' : '#94a3b8',
                fontWeight: selectedProvider === p ? 600 : 400,
              }}
            >
              {p === 'claude' ? 'Claude (Anthropic)' : 'Gemini (Google)'}
            </button>
          ))}
        </div>

        {/* Channels */}
        <div style={{ padding: '12px', flex: 1 }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>Channels</div>
          {CHANNELS.map(({ id, label, icon: Icon }) => {
            const active = activeChannel === id;
            const unread = unreadCounts[id];
            return (
              <button
                key={id}
                onClick={() => setActiveChannel(id)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '7px 8px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                  marginBottom: '2px', fontSize: '12px', justifyContent: 'space-between',
                  background: active ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                  color: active ? '#38bdf8' : '#94a3b8',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Icon size={13} />
                  {label}
                </span>
                {unread > 0 && (
                  <span style={{ background: '#38bdf8', color: '#0f172a', fontSize: '10px', fontWeight: 700, borderRadius: '99px', padding: '0 5px', minWidth: '16px', textAlign: 'center' }}>
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Skills loaded */}
        <div style={{ padding: '12px', borderTop: '1px solid #334155' }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '6px' }}>Skills Loaded</div>
          {activeRole.skills.map(s => (
            <div key={s} style={{ fontSize: '10px', color: '#475569', padding: '2px 0', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <ChevronRight size={9} style={{ color: '#22c55e', flexShrink: 0 }} />
              {s}
            </div>
          ))}
        </div>
      </div>

      {/* Main Chat Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>

        {/* Channel Header */}
        <div style={{ padding: '12px 20px', borderBottom: '1px solid #334155', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#1e293b', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Hash size={15} style={{ color: '#64748b' }} />
            <span style={{ fontWeight: 600, fontSize: '14px' }}>{activeChannel}</span>
            {session.isStreaming && (
              <span style={{ fontSize: '11px', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#38bdf8', display: 'inline-block', animation: 'pulse 1s infinite' }} />
                Generating...
              </span>
            )}
            {session.isExecuting && (
              <span style={{ fontSize: '11px', color: '#f59e0b' }}>Executing...</span>
            )}
          </div>
          {(session.isStreaming || session.isExecuting) && (
            <button
              onClick={handleAbort}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '5px 10px', background: '#7f1d1d', border: '1px solid #991b1b', borderRadius: '6px', color: '#fca5a5', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
            >
              <Square size={11} />
              Abort
            </button>
          )}
        </div>

        {/* Messages */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {visibleMessages.length === 0 && (
            <div style={{ textAlign: 'center', color: '#475569', fontSize: '13px', marginTop: '40px' }}>
              {activeChannel === 'agent-chat' ? (
                <>
                  <div style={{ fontSize: '15px', fontWeight: 600, color: '#64748b', marginBottom: '6px' }}>
                    {activeRole.label} ready
                  </div>
                  <div style={{ fontSize: '12px', color: '#475569' }}>{activeRole.description}</div>
                </>
              ) : `No messages in #${activeChannel} yet.`}
            </div>
          )}

          {visibleMessages.map(msg => (
            <MessageBubble key={msg.id} msg={msg} />
          ))}

          {/* Tool approval banner */}
          {session.pendingApproval && activeChannel === 'agent-chat' && (
            <div style={{ background: '#1c1917', border: '1px solid #78350f', borderRadius: '8px', padding: '12px 14px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#fbbf24', marginBottom: '4px' }}>
                Tool Approval Required: {session.pendingApproval.toolName}
              </div>
              <div style={{ fontSize: '11px', color: '#a16207', marginBottom: '10px', fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
                {JSON.stringify(session.pendingApproval.input, null, 2).slice(0, 300)}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={() => handleApproval('approve')} style={{ padding: '5px 14px', background: '#166534', border: '1px solid #15803d', borderRadius: '5px', color: '#86efac', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                  Approve
                </button>
                <button onClick={() => handleApproval('deny')} style={{ padding: '5px 14px', background: '#7f1d1d', border: '1px solid #991b1b', borderRadius: '5px', color: '#fca5a5', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                  Deny
                </button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        {activeChannel === 'agent-chat' && (
          <div style={{ padding: '12px 20px', borderTop: '1px solid #334155', background: '#1e293b', flexShrink: 0 }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', background: '#0f172a', borderRadius: '8px', border: '1px solid #334155', padding: '4px 4px 4px 12px' }}>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                placeholder={session.channelSessionId ? `Message #agent-chat (${activeRole.label})...` : 'Starting session...'}
                disabled={!session.channelSessionId || session.isStreaming}
                style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#e2e8f0', fontSize: '13px', padding: '6px 0' }}
              />
              <button
                onClick={handleSend}
                disabled={!input.trim() || !session.channelSessionId || session.isStreaming}
                style={{ padding: '7px 12px', background: input.trim() && session.channelSessionId && !session.isStreaming ? '#0284c7' : '#1e293b', border: 'none', borderRadius: '6px', color: '#fff', cursor: 'pointer', transition: 'background 0.15s', display: 'flex', alignItems: 'center' }}
              >
                <Send size={14} />
              </button>
            </div>
            {!session.channelSessionId && startError && (
              <div style={{ marginTop: '6px', fontSize: '11px', color: '#f87171' }}>
                {startError} — <button onClick={startSession} style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: '11px', padding: 0, textDecoration: 'underline' }}>Retry</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Panel — Code Editor + Execute */}
      <div style={{ width: '380px', background: '#1e293b', borderLeft: '1px solid #334155', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #334155', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Code size={14} style={{ color: '#64748b' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Execution Engine</span>
          </div>
          <button
            onClick={handleExecute}
            disabled={!session.channelSessionId || session.isExecuting || !codeContent.trim()}
            style={{
              display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px',
              background: session.channelSessionId && !session.isExecuting ? '#166534' : '#1e293b',
              border: '1px solid #15803d', borderRadius: '5px', color: '#86efac',
              fontSize: '11px', fontWeight: 700, cursor: 'pointer',
            }}
          >
            <Play size={11} />
            {session.isExecuting ? 'Running...' : 'Execute'}
          </button>
        </div>
        <textarea
          value={codeContent}
          onChange={e => setCodeContent(e.target.value)}
          spellCheck={false}
          style={{
            flex: 1, background: '#0f172a', color: '#94a3b8', fontFamily: 'monospace',
            fontSize: '12px', padding: '14px', resize: 'none', border: 'none', outline: 'none',
            lineHeight: 1.6,
          }}
        />
      </div>

    </div>
  );
}

// ----------------------------------------------------------------
// Message Bubble
// ----------------------------------------------------------------
function MessageBubble({ msg }: { msg: ChannelMessage }) {
  const isUser = msg.role === 'user';
  const isSystem = msg.role === 'system';
  const isError = msg.role === 'error';
  const isTool = msg.role === 'tool';

  if (isSystem) {
    return (
      <div style={{ textAlign: 'center', fontSize: '11px', color: '#475569', padding: '2px 0' }}>
        {msg.content}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: isUser ? 'row-reverse' : 'row', gap: '10px', alignItems: 'flex-start' }}>
      <div style={{
        width: '28px', height: '28px', borderRadius: '6px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '11px', fontWeight: 700,
        background: isUser ? '#0284c7' : isError ? '#7f1d1d' : isTool ? '#1c1917' : '#1e3a5f',
        color: isUser ? '#fff' : isError ? '#fca5a5' : isTool ? '#fbbf24' : '#93c5fd',
      }}>
        {isUser ? 'U' : isError ? '!' : isTool ? 'T' : 'A'}
      </div>
      <div style={{ maxWidth: '80%', flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '3px', flexDirection: isUser ? 'row-reverse' : 'row' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: isUser ? '#38bdf8' : isError ? '#f87171' : isTool ? '#fbbf24' : '#94a3b8' }}>
            {isUser ? 'You' : isError ? 'Error' : isTool ? `Tool: ${msg.toolName}` : 'Agent'}
          </span>
          <span style={{ fontSize: '10px', color: '#334155' }}>{msg.timestamp}</span>
        </div>
        <div style={{
          background: isUser ? '#0c4a6e' : isError ? '#1c0a0a' : isTool ? '#1c1917' : '#1e293b',
          border: `1px solid ${isUser ? '#0369a1' : isError ? '#7f1d1d' : isTool ? '#78350f' : '#334155'}`,
          borderRadius: '8px', padding: '8px 12px',
          fontSize: '12px', lineHeight: 1.65, color: '#cbd5e1',
          fontFamily: msg.channel === 'execution-logs' || isTool ? 'monospace' : 'inherit',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        }}>
          {msg.content}
          {msg.isStreaming && <span style={{ animation: 'blink 1s step-end infinite', color: '#38bdf8' }}>|</span>}
        </div>
      </div>
    </div>
  );
}
