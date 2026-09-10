import React, { useState, useEffect, useRef } from 'react';
import { Send, Loader2, PlayCircle } from 'lucide-react';
import { authenticatedFetch } from '../../../utils/api.js';
import { SwarmPanel } from '../../hydro-workspace/SwarmPanel';

interface ProposedSwarm {
  objective: string;
  tasks: any[];
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  proposedSwarm?: ProposedSwarm | null;
}

interface MonitorChatProps {
  /** Current dashboard state (active vertical, visible signals, ENSO phase, selected region) — sent as-is so answers stay grounded in what's actually on screen. */
  context: Record<string, any>;
}

/**
 * Self-contained chat widget for the Hydro Monitor dashboard — local state only,
 * no session/WebSocket coupling (mirrors SwarmPanel.tsx/IntelligencePanel.tsx,
 * not the heavyweight main ChatInterface). Answers questions grounded in the
 * current view via a single non-tool LLM turn, and can launch a real
 * hydro-swarm analysis when the model proposes one.
 */
export const MonitorChat: React.FC<MonitorChatProps> = ({ context }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSwarmId, setActiveSwarmId] = useState<string | null>(null);

  const ask = async (question: string, { showAsUserMessage = true } = {}) => {
    if (!question || loading) return;
    setError(null);
    if (showAsUserMessage) setMessages(prev => [...prev, { role: 'user', text: question }]);
    setLoading(true);
    try {
      const res = await authenticatedFetch('/api/hydro-intelligence/monitor-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, context }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMessages(prev => [...prev, { role: 'assistant', text: data.answer, proposedSwarm: data.proposedSwarm }]);
    } catch (e: any) {
      setError(e.message || 'Failed to reach the assistant');
    } finally {
      setLoading(false);
    }
  };

  const handleSend = async () => {
    const question = input.trim();
    if (!question) return;
    setInput('');
    await ask(question);
  };

  // Proactively lead with an insight the moment the panel opens, instead of
  // sitting empty until the user thinks of a question — this is meant to
  // surface what's notable in the data already on screen, not just answer
  // whatever's typed in.
  const askedInsight = useRef(false);
  useEffect(() => {
    if (askedInsight.current) return;
    askedInsight.current = true;
    ask(`Give me a short, concrete summary of what's notable right now in this ${context.activeVerticalLabel || context.activeVertical} view — call out any values that stand out (extremes, percentiles, active alerts), not a generic description of the vertical.`, { showAsUserMessage: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRunAnalysis = async (proposedSwarm: ProposedSwarm) => {
    setError(null);
    try {
      const res = await authenticatedFetch('/api/hydro-swarm/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objective: proposedSwarm.objective, projectPath: '', tasks: proposedSwarm.tasks }),
      });
      const data = await res.json();
      if (data.swarmId) setActiveSwarmId(data.swarmId);
      else setError(data.error || 'Could not launch analysis');
    } catch (e: any) {
      setError(e.message || 'Could not launch analysis');
    }
  };

  if (activeSwarmId) {
    return (
      <div style={{ padding: 12 }}>
        <SwarmPanel swarmId={activeSwarmId} onClose={() => setActiveSwarmId(null)} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.6 }}>
            Ask about what's on screen — e.g. "what's driving the drought signal right now?" — or ask for an analysis — e.g. "check the SPI trend for this region" — to launch a real compute pipeline.
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '92%',
              background: m.role === 'user' ? '#0284c7' : '#f1f5f9',
              color: m.role === 'user' ? '#fff' : '#0f172a',
              borderRadius: 10,
              padding: '8px 12px',
              fontSize: 12,
              lineHeight: 1.5,
            }}
          >
            {m.text}
            {m.proposedSwarm && (
              <button
                onClick={() => handleRunAnalysis(m.proposedSwarm!)}
                style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: '#0f172a', color: '#fff', border: 'none', cursor: 'pointer' }}
              >
                <PlayCircle size={13} /> Run this analysis ({m.proposedSwarm.tasks.length} step{m.proposedSwarm.tasks.length !== 1 ? 's' : ''})
              </button>
            )}
          </div>
        ))}
        {loading && (
          <div style={{ fontSize: 11, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Loader2 size={12} className="animate-spin" /> Thinking...
          </div>
        )}
        {error && <div style={{ fontSize: 11, color: '#ef4444' }}>{error}</div>}
      </div>
      <div style={{ flexShrink: 0, padding: 10, borderTop: '1px solid #e2e8f0', display: 'flex', gap: 6 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); }}
          placeholder="Ask a question..."
          style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, outline: 'none' }}
        />
        <button
          onClick={handleSend}
          disabled={loading || !input.trim()}
          style={{ padding: '8px 10px', borderRadius: 8, background: '#0284c7', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', opacity: loading || !input.trim() ? 0.5 : 1 }}
        >
          <Send size={14} />
        </button>
      </div>
    </div>
  );
};
