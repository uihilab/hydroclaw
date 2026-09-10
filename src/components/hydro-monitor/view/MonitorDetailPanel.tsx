import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { authenticatedFetch } from '../../../utils/api.js';
import { TimeSeriesChart, ChartSeries, ReferenceLine } from './TimeSeriesChart';

interface MonitorDetailPanelProps {
  vertical: string;
  point: any;
}

const DAY_OPTIONS = [7, 30, 90];

const badgeStyle: React.CSSProperties = {
  display: 'inline-block', padding: '3px 8px', borderRadius: 20, fontSize: 10, fontWeight: 700,
};

function PercentileBadge({ percentile }: { percentile?: number }) {
  if (percentile == null) return null;
  const color = percentile >= 90 ? '#ef4444' : percentile >= 75 ? '#d97706' : percentile <= 10 ? '#0284c7' : '#10b981';
  return <span style={{ ...badgeStyle, background: `${color}1a`, color }}>{percentile}th percentile</span>;
}

function DaySelector({ days, setDays }: { days: number; setDays: (d: number) => void }) {
  return (
    <div style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
      {DAY_OPTIONS.map(d => (
        <button
          key={d}
          onClick={() => setDays(d)}
          style={{
            padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer',
            background: days === d ? '#0f172a' : '#f1f5f9', color: days === d ? '#fff' : '#64748b', border: 'none',
          }}
        >
          {d}d
        </button>
      ))}
    </div>
  );
}

/**
 * Click-to-drill-down side panel for a selected Hydro Monitor point. Local
 * state only, authenticatedFetch — same lightweight, self-contained pattern
 * as SwarmPanel.tsx/MonitorChat.tsx, not the heavyweight main chat.
 */
export const MonitorDetailPanel: React.FC<MonitorDetailPanelProps> = ({ vertical, point }) => {
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [series, setSeries] = useState<ChartSeries[]>([]);
  const [referenceLines, setReferenceLines] = useState<ReferenceLine[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [yLabel, setYLabel] = useState('');

  useEffect(() => {
    if (vertical === 'wildfire') { setLoading(false); return; } // no fetch — fields already in `point`

    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        if (vertical === 'surface') {
          const [histRes, fcRes] = await Promise.all([
            authenticatedFetch(`/api/hydro-data/usgs/streamflow?site=${point.site}&period=${days}d`),
            authenticatedFetch(`/api/hydro-data/nwps-forecast?usgsId=${point.site}`),
          ]);
          const hist = histRes.ok ? await histRes.json() : { data: [] };
          const fc = fcRes.ok ? await fcRes.json() : { available: false };
          if (cancelled) return;

          const observedPoints = (hist.data?.[0]?.data || []).map((d: any) => ({ x: new Date(d.datetime).getTime(), y: d.value })).filter((p: any) => !isNaN(p.y));
          const newSeries: ChartSeries[] = [{ label: 'Observed', color: '#0284c7', points: observedPoints }];
          const newRefs: ReferenceLine[] = [];
          let newNote: string | null = null;

          if (fc.available) {
            const forecastPoints = (fc.forecast || []).map((d: any) => ({ x: new Date(d.validTime).getTime(), y: d.flowKcfs * 1000 })).filter((p: any) => !isNaN(p.y));
            if (forecastPoints.length) newSeries.push({ label: 'NWM Forecast', color: '#7c3aed', dashed: true, points: forecastPoints });

            const floodColors: Record<string, string> = { action: '#eab308', minor: '#f97316', moderate: '#ef4444', major: '#991b1b' };
            const stageOnlyCats: string[] = [];
            for (const cat of fc.floodCategories || []) {
              if (cat.flowKcfs != null) {
                newRefs.push({ value: cat.flowKcfs * 1000, label: `${cat.name} flood stage`, color: floodColors[cat.name] || '#94a3b8' });
              } else if (cat.stageFt != null) {
                stageOnlyCats.push(`${cat.name} (${cat.stageFt} ft stage)`);
              }
            }
            if (stageOnlyCats.length) newNote = `Flood categories defined in stage, not flow, for this gauge: ${stageOnlyCats.join(', ')}.`;
          } else {
            newNote = `No NWM-modeled forecast available for this gauge (${fc.reason || 'not mapped'}).`;
          }

          setSeries(newSeries);
          setReferenceLines(newRefs);
          setNote(newNote);
          setYLabel(point.unit || 'ft³/s');
        } else if (vertical === 'groundwater') {
          const res = await authenticatedFetch(`/api/hydro-data/usgs/groundwater?site=${point.site}&period=${days}d`);
          const json = res.ok ? await res.json() : { data: [] };
          if (cancelled) return;
          const points = (json.data?.[0]?.data || []).map((d: any) => ({ x: new Date(d.date).getTime(), y: d.depthToWater })).filter((p: any) => !isNaN(p.y));
          setSeries([{ label: 'Depth to water', color: '#7c3aed', points }]);
          setReferenceLines([]);
          setNote(null);
          setYLabel('ft below land surface');
        } else if (vertical === 'snow') {
          const res = await authenticatedFetch(`/api/hydro-data/snotel-detail?station=${encodeURIComponent(point.stationTriplet)}&days=${days}`);
          const json = res.ok ? await res.json() : { current: [], lastYear: [] };
          if (cancelled) return;
          const toPoints = (arr: any[]) => (arr || []).map(d => ({ x: new Date(d.date).getTime(), y: d.sweIn })).filter(p => p.y != null && !isNaN(p.y));
          const newSeries: ChartSeries[] = [{ label: 'This water year', color: '#0284c7', points: toPoints(json.current) }];
          if (json.lastYear?.length) newSeries.push({ label: 'Last water year', color: '#94a3b8', dashed: true, points: toPoints(json.lastYear) });
          setSeries(newSeries);
          setReferenceLines([]);
          setNote(null);
          setYLabel('in SWE');
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message || 'Failed to load detail data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [vertical, point, days]);

  if (vertical === 'wildfire') {
    return (
      <div style={{ padding: 16, fontSize: 12, color: '#334155', lineHeight: 1.7 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{point.name || 'Fire detection'}</div>
        <div>Brightness: <strong>{point.brightness ?? '—'} K</strong></div>
        <div>Confidence: <strong>{point.confidence ?? '—'}</strong></div>
        <div>Detected: <strong>{point.acqDate || '—'}{point.acqTime ? ` ${point.acqTime}` : ''}</strong></div>
        <div>Satellite: <strong>{point.satellite || 'VIIRS'}</strong></div>
        <div style={{ marginTop: 10, fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>
          FIRMS/EONET detections are discrete events, not a continuous station record — no history chart applies here.
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <PercentileBadge percentile={point.percentile} />
      </div>
      <DaySelector days={days} setDays={setDays} />
      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#94a3b8', padding: '20px 0' }}>
          <Loader2 size={14} className="animate-spin" /> Loading history...
        </div>
      ) : error ? (
        <div style={{ fontSize: 12, color: '#ef4444' }}>{error}</div>
      ) : (
        <>
          <TimeSeriesChart series={series} yLabel={yLabel} referenceLines={referenceLines} />
          {note && <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>{note}</div>}
        </>
      )}
    </div>
  );
};
