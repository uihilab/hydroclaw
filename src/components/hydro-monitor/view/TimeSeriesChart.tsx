import React, { useState } from 'react';

export interface ChartSeries {
  label: string;
  color: string;
  points: { x: number; y: number }[]; // x = epoch ms
  dashed?: boolean;
}

export interface ReferenceLine {
  value: number;
  label: string;
  color: string;
}

interface TimeSeriesChartProps {
  series: ChartSeries[];
  yLabel: string;
  referenceLines?: ReferenceLine[];
  height?: number;
}

const MARGIN = { top: 12, right: 12, bottom: 24, left: 48 };

/**
 * Small, dependency-free SVG line chart — this repo has no charting library
 * (only a hand-rolled SVG donut in TokenUsagePie.tsx), so this follows that
 * same precedent rather than adding a new dependency for a handful of charts.
 * Supports multiple series (e.g. observed vs. forecast, this-year vs. last-year)
 * and simple reference lines (e.g. NWM flood-category thresholds).
 */
export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({ series, yLabel, referenceLines = [], height = 220 }) => {
  const [hover, setHover] = useState<{ x: number; y: number; label: string; value: number; date: string } | null>(null);
  const width = 480;

  const allPoints = series.flatMap(s => s.points);
  if (allPoints.length === 0) {
    return <div style={{ fontSize: 12, color: '#94a3b8', textAlign: 'center', padding: '24px 0' }}>No data available for this range.</div>;
  }

  const xMin = Math.min(...allPoints.map(p => p.x));
  const xMax = Math.max(...allPoints.map(p => p.x));
  const yValues = [...allPoints.map(p => p.y), ...referenceLines.map(r => r.value)];
  const yMin = Math.min(...yValues);
  const yMax = Math.max(...yValues);
  const yPad = (yMax - yMin) * 0.1 || 1;
  const yLo = yMin - yPad;
  const yHi = yMax + yPad;

  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;

  const sx = (x: number) => MARGIN.left + (xMax === xMin ? plotW / 2 : ((x - xMin) / (xMax - xMin)) * plotW);
  const sy = (y: number) => MARGIN.top + plotH - ((y - yLo) / (yHi - yLo)) * plotH;

  const toPath = (points: { x: number; y: number }[]) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ');

  const yTicks = 4;
  const yTickValues = Array.from({ length: yTicks + 1 }, (_, i) => yLo + ((yHi - yLo) / yTicks) * i);

  const xTicks = 4;
  const xTickValues = Array.from({ length: xTicks + 1 }, (_, i) => xMin + ((xMax - xMin) / xTicks) * i);

  return (
    <div style={{ position: 'relative' }}>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', fontFamily: 'inherit' }}>
        {/* Y gridlines + labels */}
        {yTickValues.map((v, i) => (
          <g key={i}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={sy(v)} y2={sy(v)} stroke="#f1f5f9" strokeWidth={1} />
            <text x={MARGIN.left - 6} y={sy(v) + 3} fontSize={9} fill="#94a3b8" textAnchor="end">{v.toFixed(v < 10 ? 1 : 0)}</text>
          </g>
        ))}
        {/* X labels */}
        {xTickValues.map((v, i) => (
          <text key={i} x={sx(v)} y={height - 6} fontSize={9} fill="#94a3b8" textAnchor="middle">
            {new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </text>
        ))}
        {/* Reference lines (e.g. flood categories) */}
        {referenceLines.map((r, i) => (
          <g key={`ref-${i}`}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={sy(r.value)} y2={sy(r.value)} stroke={r.color} strokeWidth={1} strokeDasharray="3 3" />
            <text x={width - MARGIN.right} y={sy(r.value) - 3} fontSize={8} fill={r.color} textAnchor="end">{r.label}</text>
          </g>
        ))}
        {/* Series lines + hover targets */}
        {series.map((s, si) => (
          <g key={si}>
            <path d={toPath(s.points)} fill="none" stroke={s.color} strokeWidth={1.75} strokeDasharray={s.dashed ? '5 4' : undefined} />
            {s.points.map((p, pi) => (
              <circle
                key={pi}
                cx={sx(p.x)} cy={sy(p.y)} r={4}
                fill="transparent"
                onMouseEnter={() => setHover({ x: sx(p.x), y: sy(p.y), label: s.label, value: p.y, date: new Date(p.x).toLocaleString() })}
                onMouseLeave={() => setHover(null)}
              />
            ))}
          </g>
        ))}
        {hover && (
          <circle cx={hover.x} cy={hover.y} r={3} fill="#0f172a" />
        )}
        {/* Tooltip rendered as native SVG (not an HTML overlay) so its position
            stays correct in the chart's own coordinate space regardless of how
            much the browser scales the SVG to fit its container — an HTML div
            positioned with viewBox-space pixel offsets would overflow sideways
            whenever the rendered width differs from the viewBox width. */}
        {hover && (() => {
          const boxW = 130;
          const boxX = Math.min(Math.max(hover.x + 8, MARGIN.left), width - MARGIN.right - boxW);
          const boxY = Math.max(hover.y - 34, 0);
          return (
            <g style={{ pointerEvents: 'none' }}>
              <rect x={boxX} y={boxY} width={boxW} height={30} rx={5} fill="rgba(15,23,42,0.92)" />
              <text x={boxX + 6} y={boxY + 13} fontSize={9} fontWeight={700} fill="#fff">
                {hover.label}: {hover.value.toFixed(2)} {yLabel}
              </text>
              <text x={boxX + 6} y={boxY + 24} fontSize={8} fill="#94a3b8">{hover.date}</text>
            </g>
          );
        })()}
      </svg>
      <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 4, flexWrap: 'wrap' }}>
        {series.map((s, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, color: '#64748b' }}>
            <span style={{ width: 12, height: 2, background: s.color, display: 'inline-block', ...(s.dashed ? { borderTop: `2px dashed ${s.color}`, background: 'none', height: 0 } : {}) }} />
            {s.label}
          </div>
        ))}
      </div>
    </div>
  );
};
