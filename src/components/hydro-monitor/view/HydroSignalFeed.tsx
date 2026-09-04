import React, { useState } from 'react';

interface Signal {
  id: string;
  vertical: string;
  severity: 'none' | 'watch' | 'warning' | 'emergency' | 'moderate';
  title: string;
  description: string;
  timestamp: string;
  // Extended fields populated for global-hazards
  eventType?: string;
  country?: string;
  alertScore?: number;
  gdacsUrl?: string;
  affectedPop?: number;
  lat?: number;
  lon?: number;
}

interface HydroSignalFeedProps {
  signals: Signal[];
  loading?: boolean;
}

const SEVERITY_BAR: Record<string, { color: string; label: string }> = {
  emergency: { color: '#ef4444', label: 'Emergency' },
  warning:   { color: '#f97316', label: 'Warning' },
  moderate:  { color: '#f59e0b', label: 'Moderate' },
  watch:     { color: '#eab308', label: 'Watch' },
  none:      { color: '#10b981', label: 'Nominal' },
};

const VERTICAL_BADGE: Record<string, { bg: string; color: string }> = {
  'global-hazards': { bg: 'rgba(239,68,68,0.15)', color: '#f87171' },
  drought:          { bg: 'rgba(249,115,22,0.15)', color: '#fb923c' },
  surface:          { bg: 'rgba(56,189,248,0.15)', color: '#38bdf8' },
  groundwater:      { bg: 'rgba(52,211,153,0.15)', color: '#34d399' },
  climatological:   { bg: 'rgba(129,140,248,0.15)', color: '#818cf8' },
};

function EventCard({ signal }: { signal: Signal }) {
  const [expanded, setExpanded] = useState(false);

  const sev = SEVERITY_BAR[signal.severity] ?? SEVERITY_BAR.none;
  const badge = VERTICAL_BADGE[signal.vertical] ?? { bg: '#f1f5f9', color: '#475569' };
  const ts = (() => {
    try { return new Date(signal.timestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch { return signal.timestamp; }
  })();

  return (
    <div
      style={{
        borderRadius: 10,
        background: '#f8fafc',
        border: '1px solid rgba(255,255,255,0.08)',
        borderLeft: `3px solid ${sev.color}`,
        marginBottom: 8,
        overflow: 'hidden',
        cursor: 'pointer',
        transition: 'background 0.15s',
      }}
      onClick={() => setExpanded(e => !e)}
      onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
      onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
    >
      {/* Header row */}
      <div style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: badge.bg, color: badge.color, letterSpacing: '0.05em' }}>
              {signal.vertical.toUpperCase().replace('-', ' ')}
            </span>
            <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: `${sev.color}22`, color: sev.color }}>
              {sev.label}
            </span>
            {signal.alertScore != null && (
              <span style={{ fontSize: 10, color: '#475569' }}>Score: {signal.alertScore.toFixed(1)}</span>
            )}
          </div>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#f1f5f9', lineHeight: 1.3, marginBottom: 2 }}>
            {signal.title}
          </div>
          {signal.country && (
            <div style={{ fontSize: 11, color: '#475569' }}>{signal.country}</div>
          )}
        </div>
        <div style={{ fontSize: 10, color: '#475569', flexShrink: 0, textAlign: 'right', marginTop: 2 }}>
          {ts}<br />
          <span style={{ color: expanded ? '#38bdf8' : '#334155', fontSize: 11 }}>{expanded ? '▲' : '▼'}</span>
        </div>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div style={{ padding: '0 12px 12px 12px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ paddingTop: 10, fontSize: 12, color: '#475569', lineHeight: 1.7 }}>
            {signal.description}
          </div>

          {/* Data rows for hazard events */}
          {(signal.eventType || signal.affectedPop != null || signal.lat != null) && (
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 16px' }}>
              {signal.eventType && (
                <div>
                  <div style={{ fontSize: 9, color: '#475569', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Event Type</div>
                  <div style={{ fontSize: 12, color: '#0f172a', fontWeight: 600 }}>{signal.eventType}</div>
                </div>
              )}
              {signal.alertScore != null && (
                <div>
                  <div style={{ fontSize: 9, color: '#475569', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Alert Score</div>
                  <div style={{ fontSize: 12, color: sev.color, fontWeight: 700 }}>{signal.alertScore.toFixed(2)}</div>
                </div>
              )}
              {signal.lat != null && signal.lon != null && (
                <div>
                  <div style={{ fontSize: 9, color: '#475569', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Coordinates</div>
                  <div style={{ fontSize: 11, color: '#475569', fontFamily: 'monospace' }}>{signal.lat.toFixed(2)}, {signal.lon.toFixed(2)}</div>
                </div>
              )}
              {signal.affectedPop != null && signal.affectedPop > 0 && (
                <div>
                  <div style={{ fontSize: 9, color: '#475569', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Affected Pop.</div>
                  <div style={{ fontSize: 12, color: '#f97316', fontWeight: 600 }}>{signal.affectedPop.toLocaleString()}</div>
                </div>
              )}
            </div>
          )}

          {/* GDACS link */}
          {signal.gdacsUrl && (
            <a
              href={signal.gdacsUrl}
              target="_blank"
              rel="noreferrer"
              onClick={e => e.stopPropagation()}
              style={{
                display: 'inline-block', marginTop: 10,
                padding: '5px 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                background: 'rgba(2,132,199,0.12)', color: '#38bdf8',
                border: '1px solid rgba(2,132,199,0.25)', textDecoration: 'none',
              }}
            >
              View full report on GDACS
            </a>
          )}
        </div>
      )}
    </div>
  );
}

export const HydroSignalFeed: React.FC<HydroSignalFeedProps> = ({ signals, loading }) => {
  if (loading) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: '#475569' }}>
        <div style={{ width: 28, height: 28, borderRadius: '50%', border: '3px solid #0284c7', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        Fetching live signals...
      </div>
    );
  }

  if (signals.length === 0) {
    return (
      <div style={{ padding: 24, color: '#475569', fontSize: 13, lineHeight: 1.6 }}>
        <div style={{ fontWeight: 600, color: '#475569', marginBottom: 6 }}>No active signals</div>
        Conditions appear nominal for this vertical. Data is refreshed automatically — check back or switch to a different vertical.
      </div>
    );
  }

  // Sort: emergencies first
  const sorted = [...signals].sort((a, b) => {
    const order = { emergency: 0, warning: 1, moderate: 2, watch: 3, none: 4 };
    return (order[a.severity as keyof typeof order] ?? 4) - (order[b.severity as keyof typeof order] ?? 4);
  });

  const emergencyCount = sorted.filter(s => s.severity === 'emergency').length;
  const warningCount = sorted.filter(s => s.severity === 'warning' || s.severity === 'moderate').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Summary bar */}
      <div style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', gap: 12, alignItems: 'center', flexShrink: 0 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {signals.length} signals
        </div>
        {emergencyCount > 0 && (
          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
            {emergencyCount} emergency
          </span>
        )}
        {warningCount > 0 && (
          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: 'rgba(249,115,22,0.15)', color: '#f97316' }}>
            {warningCount} warning
          </span>
        )}
        <div style={{ fontSize: 10, color: '#334155', marginLeft: 'auto' }}>Click to expand</div>
      </div>

      {/* Event list */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '10px 10px' }}>
        {sorted.map(signal => (
          <EventCard key={signal.id} signal={signal} />
        ))}
      </div>
    </div>
  );
};
