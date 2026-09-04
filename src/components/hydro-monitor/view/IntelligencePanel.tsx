import React, { useState, useEffect } from 'react';
import { authenticatedFetch } from '../../../utils/api.js';

interface IntelligencePanelProps {
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  globalBrief: { enso: { phase: string; magnitude: string; source: string }; activeEvents: any[] } | null;
  onClear: () => void;
  onLaunchPipeline: (manifestId: string, projectPath: string, tasks: any[]) => void;
  projects: { id: string; name: string; path: string }[];
}

export const IntelligencePanel = ({ bbox, globalBrief, onClear, onLaunchPipeline, projects }: IntelligencePanelProps) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [basinBrief, setBasinBrief] = useState<any>(null);
  const [manifests, setManifests] = useState<any[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>(
    projects.find(p => p.path)?.path || ''
  );
  const [expandedManifest, setExpandedManifest] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const briefRes = await authenticatedFetch(`/api/hydro-intelligence/basin-brief?bbox=${bbox.join(',')}`);
        if (!briefRes.ok) throw new Error('Failed to fetch basin brief');
        const briefData = await briefRes.json();
        
        if (!active) return;
        setBasinBrief(briefData);

        const probRes = await authenticatedFetch('/api/hydro-intelligence/identify-problem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ basinBrief: briefData, userGoal: '' })
        });
        if (!probRes.ok) throw new Error('Failed to identify problem');
        const probData = await probRes.json();
        
        if (!active) return;
        setManifests(probData.manifests || []);
      } catch (err: any) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [bbox]);

  const getDroughtColor = (cat: string) => {
    switch(cat) {
      case 'D0': return 'bg-yellow-400 text-yellow-900';
      case 'D1': return 'bg-orange-400 text-orange-900';
      case 'D2': return 'bg-orange-600 text-white';
      case 'D3': return 'bg-red-500 text-white';
      case 'D4': return 'bg-red-800 text-white';
      default: return 'bg-green-100 text-green-800';
    }
  };

  const getFlowStatus = (pct: number) => {
    if (pct < 10) return { label: 'Critically Low', color: 'text-red-600' };
    if (pct < 25) return { label: 'Below Normal', color: 'text-orange-600' };
    if (pct < 75) return { label: 'Normal', color: 'text-green-600' };
    if (pct < 90) return { label: 'Above Normal', color: 'text-blue-600' };
    return { label: 'Critically High', color: 'text-red-600' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#12161f', fontSize: 13, color: '#e2e8f0' }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.07)', background: 'transparent', flexShrink: 0 }}>
        <div className="font-semibold text-slate-800 truncate" title={`Analyzing region ${bbox.map(n => n.toFixed(2)).join(', ')}`}>
          Analyzing region {bbox[0].toFixed(1)},{bbox[1].toFixed(1)} &rarr; {bbox[2].toFixed(1)},{bbox[3].toFixed(1)}
        </div>
      </div>
      
      {error && (
        <div style={{ background: 'rgba(245,158,11,0.1)', color: '#fbbf24', padding: 12, fontSize: 12, borderBottom: '1px solid rgba(245,158,11,0.2)' }}>
          <strong>Notice:</strong> {error}
        </div>
      )}

      <div className="p-4 flex-1 overflow-y-auto space-y-6">
        <div style={{ margin: '12px 16px', padding: '10px 14px', borderRadius: 8, background: 'rgba(2,132,199,0.08)', border: '1px solid rgba(2,132,199,0.2)', fontSize: 11, color: '#64748b', lineHeight: 1.7 }}>
          <div style={{ fontWeight: 700, color: '#38bdf8', marginBottom: 4, fontSize: 12 }}>Region Selected</div>
          Pulling USGS stream gauge data, NWS flood alerts, drought status, and precip anomaly for this bounding box. Scroll down to see ranked analysis pipelines you can run.
        </div>
        <section>
          <h3 style={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 12, marginBottom: 12 }}>Global Context</h3>
          <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', padding: 12, marginBottom: 8 }}>
            {globalBrief?.enso ? (
              <div className="flex items-center justify-between">
                <span className="text-slate-600">ENSO Status</span>
                <span className={`px-2 py-1 rounded-full text-xs font-bold border opacity-80 ${
                  globalBrief.enso.phase === 'La Niña' ? 'bg-blue-100 text-blue-700 border-blue-700' : 
                  globalBrief.enso.phase === 'El Niño' ? 'bg-red-100 text-red-700 border-red-700' : 
                  'bg-slate-100 text-slate-700 border-slate-700'
                }`}>
                  {globalBrief.enso.phase} ({globalBrief.enso.magnitude})
                </span>
              </div>
            ) : <div className="text-slate-400 italic">No ENSO data available</div>}
            
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-slate-600">Active Global Events</span>
              <span className="font-semibold text-slate-800">{globalBrief?.activeEvents?.length || 0}</span>
            </div>
          </div>
        </section>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '40px 0' }}><div style={{ width: 32, height: 32, border: '4px solid #38bdf8', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div></div>
        ) : basinBrief && (
          <section>
            <h3 style={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 12, marginBottom: 12 }}>Basin Context</h3>
            <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', padding: 12, marginBottom: 8 }}>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Drought Status</span>
                {basinBrief.droughtCategory ? (
                  <span className={`px-2 py-1 rounded font-bold text-xs ${getDroughtColor(basinBrief.droughtCategory)}`}>
                    {basinBrief.droughtCategory}
                  </span>
                ) : (
                  <span className="px-2 py-1 rounded font-bold text-xs bg-green-100 text-green-800">No drought data</span>
                )}
              </div>
              
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="text-slate-600">Streamflow</span>
                {basinBrief.flowPercentile != null ? (
                  <div className="flex flex-col items-end">
                    <span className="font-semibold">{basinBrief.flowPercentile}th percentile</span>
                    <span className={`text-xs font-medium ${getFlowStatus(basinBrief.flowPercentile).color}`}>
                      {getFlowStatus(basinBrief.flowPercentile).label}
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-400 italic">Unknown</span>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-600">Flood Alerts</span>
                  <span className="font-semibold">{basinBrief.alerts?.length || 0} active</span>
                </div>
                {basinBrief.alerts && basinBrief.alerts.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {basinBrief.alerts.slice(0, 3).map((a: any, i: number) => (
                      <span key={i} className="px-2 py-0.5 bg-red-50 text-red-700 border border-red-200 rounded text-xs truncate max-w-[150px]">
                        {a.event || 'Warning'}
                      </span>
                    ))}
                    {basinBrief.alerts.length > 3 && (
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-xs">+{basinBrief.alerts.length - 3} more</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {!loading && manifests.length > 0 && (
          <section>
            <h3 style={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 12, marginBottom: 12 }}>Identified Problems</h3>
            <div className="space-y-3">
              {manifests.slice(0, 3).map((manifest, idx) => {
                const isExpanded = expandedManifest === manifest.id;
                const score = manifest.score || 0;
                return (
                  <div key={idx} className={`bg-white rounded-lg border shadow-sm overflow-hidden transition-all ${idx === 0 ? 'border-sky-300 ring-1 ring-sky-300' : 'border-slate-200'}`}>
                    <div 
                      className="p-3 cursor-pointer hover:bg-slate-50"
                      onClick={() => setExpandedManifest(isExpanded ? null : manifest.id)}
                    >
                      <div className="flex justify-between items-start mb-2">
                        <h4 className="font-bold text-slate-800">{manifest.name}</h4>
                        <span className="text-xs font-mono bg-slate-100 px-1 rounded">{score}% match</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div className="h-full bg-sky-500 rounded-full" style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
                      </div>
                    </div>
                    
                    {isExpanded && (
                      <div className="p-3 border-t border-slate-100 bg-slate-50 text-xs space-y-3">
                        <p className="text-slate-600 italic">{manifest.reasoning}</p>
                        
                        <div>
                          <span className="font-semibold text-slate-700 block mb-1">Data Present:</span>
                          <div className="flex flex-wrap gap-1">
                            {manifest.dataPresent?.map((d: string, i: number) => (
                              <span key={i} className="px-1.5 py-0.5 bg-green-100 text-green-800 rounded border border-green-200">{d}</span>
                            ))}
                          </div>
                        </div>

                        <div>
                          <span className="font-semibold text-slate-700 block mb-1">Data Gaps:</span>
                          <div className="flex flex-wrap gap-1">
                            {manifest.dataGaps?.map((g: any, i: number) => (
                              <span key={i} className="px-1.5 py-0.5 bg-red-100 text-red-800 rounded border border-red-200">
                                {g.type} <span className="opacity-70">({g.preferredSource})</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        
        {!loading && manifests.length > 0 && (
          <section className="bg-sky-50 border border-sky-100 rounded-lg p-4 shadow-sm mb-6">
            <h3 style={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 12, marginBottom: 12 }}>Launch Pipeline</h3>
            <div className="space-y-4">
              <div>
                <span className="text-xs font-semibold text-sky-700 mb-1 block">Proposed Steps:</span>
                <div className="flex items-center flex-wrap gap-1 text-xs">
                  {['QA/QC', 'SPI-12', 'Attribution', 'Plot'].map((step, i, arr) => (
                    <React.Fragment key={i}>
                      <span className="px-2 py-1 bg-white border border-sky-200 text-sky-800 rounded shadow-sm font-medium">{step}</span>
                      {i < arr.length - 1 && <span className="text-sky-300">&rarr;</span>}
                    </React.Fragment>
                  ))}
                </div>
              </div>
              
              <div>
                <label className="text-xs font-semibold text-sky-700 mb-1 block">Target Project:</label>
                <select 
                  className="w-full text-sm border border-sky-200 rounded p-1.5 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  value={selectedProject}
                  onChange={e => setSelectedProject(e.target.value)}
                >
                  <option value="" disabled>Select a project...</option>
                  {projects.filter(p => p.path).map(p => (
                    <option key={p.id || p.path} value={p.path}>{p.name}</option>
                  ))}
                </select>
              </div>

              <button 
                className="w-full bg-sky-600 hover:bg-sky-700 text-white font-bold py-2 px-4 rounded shadow transition-colors disabled:opacity-50"
                disabled={!selectedProject}
                onClick={() => onLaunchPipeline(manifests[0].id, selectedProject, [])}
              >
                Launch Pipeline
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
