const fs = require('fs');

function cleanHydroMonitor() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/hydro-monitor/view/HydroMonitor.tsx';
  let content = fs.readFileSync(path, 'utf8');

  content = content.replace(/icon: '🌊'/g, "icon: 'GH'");
  content = content.replace(/icon: '🌡'/g, "icon: 'GC'");
  content = content.replace(/icon: '📊'/g, "icon: 'SW'");
  content = content.replace(/icon: '🏜'/g, "icon: 'DM'");
  
  content = content.replace(/, icon: '[^']+'/g, '');
  content = content.replace(/<span style={{ fontSize: 14 }}>{card\.icon}<\/span>\s*/g, '');

  content = content.replace(/<span style={{ fontSize: 22 }}>{activeV\.icon}<\/span>/g, "<span style={{ fontSize: 11, fontWeight: 700, padding: '3px 7px', borderRadius: 4, background: 'rgba(255,255,255,0.08)', color: '#64748b', fontFamily: 'monospace', letterSpacing: '0.05em' }}>{activeV.icon}</span>");
  content = content.replace(/<span style={{ fontSize: 15 }}>{v\.icon}<\/span>/g, "<span style={{ fontSize: 11, fontWeight: 700, padding: '3px 7px', borderRadius: 4, background: 'rgba(255,255,255,0.08)', color: '#64748b', fontFamily: 'monospace', letterSpacing: '0.05em' }}>{v.icon}</span>");

  content = content.replace(/🔍 Analyze Region/g, 'Analyze Region');
  content = content.replace(/↺ Refresh/g, 'Refresh');

  content = content.replace(/🔍 Hydrological Context/g, 'Hydrological Context');
  content = content.replace(/⚡ Live Signals/g, 'Live Signals');

  content = content.replace(/\/\* ── HEADER ─────────────────────────────────────────────── \*\//g, '/* HEADER */');
  content = content.replace(/\/\* ── Stat cards ── \*\//g, '/* Stat cards */');
  content = content.replace(/\/\* ── MAP \+ SIDE PANEL ──────────────────────────────────── \*\//g, '/* MAP + SIDE PANEL */');
  content = content.replace(/\/\* ── VERTICAL TABS ─────────────────────────────────────── \*\//g, '/* VERTICAL TABS */');

  content = content.replace(/[🌊🌡📊🏜🌐🔴📋📡🛰🗺🌍⚡📈⬇️⬆️⏱🔥📅🔍↺→✕⬛]/g, '');

  fs.writeFileSync(path, content);
  console.log('HydroMonitor.tsx cleaned');
}

function cleanHydroMap() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/hydro-monitor/view/HydroMap.tsx';
  let content = fs.readFileSync(path, 'utf8');

  content = content.replace(/'✕ Cancel Selection'/g, "'Cancel Selection'");
  content = content.replace(/'⬛ Select Region'/g, "'Select Region'");
  content = content.replace(/[🌊🌡📊🏜🌐🔴📋📡🛰🗺🌍⚡📈⬇️⬆️⏱🔥📅🔍↺→✕⬛]/g, '');

  fs.writeFileSync(path, content);
  console.log('HydroMap.tsx cleaned');
}

function cleanIntelligencePanel() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/hydro-monitor/view/IntelligencePanel.tsx';
  let content = fs.readFileSync(path, 'utf8');

  content = content.replace(
    /<div className="flex flex-col h-full bg-slate-50 relative text-sm">/,
    '<div style={{ display: \'flex\', flexDirection: \'column\', height: \'100%\', background: \'#12161f\', fontSize: 13, color: \'#e2e8f0\' }}>'
  );

  content = content.replace(
    /<div className="p-4 border-b border-slate-200 flex justify-between items-center bg-white shrink-0">/,
    '<div style={{ padding: \'12px 16px\', borderBottom: \'1px solid rgba(255,255,255,0.07)\', background: \'transparent\', flexShrink: 0 }}>'
  );

  content = content.replace(
    /<h3 className="font-bold text-slate-500 uppercase tracking-wider text-xs mb-3">/g,
    '<h3 style={{ fontWeight: 700, color: \'#64748b\', textTransform: \'uppercase\', letterSpacing: \'0.05em\', fontSize: 12, marginBottom: 12 }}>'
  );

  content = content.replace(
    /<div className="bg-white rounded-lg border border-slate-200 p-3 shadow-sm space-y-2">/g,
    '<div style={{ background: \'rgba(255,255,255,0.04)\', borderRadius: 8, border: \'1px solid rgba(255,255,255,0.08)\', padding: 12, marginBottom: 8, display: \'flex\', flexDirection: \'column\', gap: 8 }}>'
  );
  content = content.replace(
    /<div className="bg-white rounded-lg border border-slate-200 p-3 shadow-sm space-y-3">/g,
    '<div style={{ background: \'rgba(255,255,255,0.04)\', borderRadius: 8, border: \'1px solid rgba(255,255,255,0.08)\', padding: 12, marginBottom: 8, display: \'flex\', flexDirection: \'column\', gap: 12 }}>'
  );

  content = content.replace(/🚀 Launch Pipeline/g, 'Launch Pipeline');

  content = content.replace(
    /<div className="flex justify-center items-center py-10">\s*<div className="w-8 h-8 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"><\/div>\s*<\/div>/,
    '<div style={{ display: \'flex\', justifyContent: \'center\', alignItems: \'center\', padding: \'40px 0\' }}><div style={{ width: 32, height: 32, border: \'4px solid #38bdf8\', borderTopColor: \'transparent\', borderRadius: \'50%\', animation: \'spin 1s linear infinite\' }}></div></div>'
  );

  content = content.replace(
    /<div className="bg-amber-50 text-amber-800 p-3 text-xs border-b border-amber-200">/,
    '<div style={{ background: \'rgba(245,158,11,0.1)\', color: \'#fbbf24\', padding: 12, fontSize: 12, borderBottom: \'1px solid rgba(245,158,11,0.2)\' }}>'
  );

  content = content.replace(/[🚀🌊🌡📊🏜🌐🔴📋📡🛰🗺🌍⚡📈⬇️⬆️⏱🔥📅🔍↺→✕⬛]/g, '');

  const instructionHtml = `
<div style={{ margin: '12px 16px', padding: '10px 14px', borderRadius: 8, background: 'rgba(2,132,199,0.08)', border: '1px solid rgba(2,132,199,0.2)', fontSize: 11, color: '#64748b', lineHeight: 1.7 }}>
  <div style={{ fontWeight: 700, color: '#38bdf8', marginBottom: 4, fontSize: 12 }}>Region Selected</div>
  Pulling USGS stream gauge data, NWS flood alerts, drought status, and precip anomaly for this bounding box. Scroll down to see ranked analysis pipelines you can run.
</div>
`;
  content = content.replace(
    /(<div className="p-4 flex-1 overflow-y-auto space-y-6">)/,
    '$1\n' + instructionHtml
  );

  fs.writeFileSync(path, content);
  console.log('IntelligencePanel.tsx cleaned');
}

function cleanSkillsDashboard() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/SkillsDashboard.tsx';
  let content = fs.readFileSync(path, 'utf8');

  content = content.replace(/title: 'Skills Library'/g, "title: 'Hydro Skills'");
  content = content.replace(/return value === 'vibelab' \? 'dr-claw' : value;/g, "return value === 'vibelab' ? 'hydroclaw' : value;");
  content = content.replace(/activeSource === 'dr-claw'/g, "activeSource === 'hydroclaw'");
  content = content.replace(/sourceKey === 'dr-claw'/g, "sourceKey === 'hydroclaw'");
  content = content.replace(/setActiveSource\('dr-claw'\)/g, "setActiveSource('hydroclaw')");
  content = content.replace(/<'all' \| 'dr-claw' \| 'imported'>/g, "<'all' | 'hydroclaw' | 'imported'>");
  content = content.replace(/fallbackSourceKey === 'dr-claw'/g, "fallbackSourceKey === 'hydroclaw'");
  content = content.replace(/\? 'dr-claw' :/g, "? 'hydroclaw' :");

  fs.writeFileSync(path, content);
  console.log('SkillsDashboard.tsx cleaned');
}

function cleanComputePanel() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/ComputePanel.jsx';
  let content = fs.readFileSync(path, 'utf8');

  content = content.replace(/dr-claw-job/g, 'hydro-job');

  fs.writeFileSync(path, content);
  console.log('ComputePanel.jsx cleaned');
}

function cleanSkillUploadModal() {
  const path = 'c:/Users/cerazoramirez/Documents/hydroclaw/src/components/SkillUploadModal.tsx';
  let content = fs.readFileSync(path, 'utf8');

  const newDomainsStr = `{ label: 'Hydrology', value: { zh: 'Domain: Hydrology', en: 'Domain: Hydrology', ko: 'Domain: Hydrology' } },
  { label: 'Hydrometeorology', value: { zh: 'Domain: Hydrometeorology', en: 'Domain: Hydrometeorology', ko: 'Domain: Hydrometeorology' } },
  { label: 'Hydraulics', value: { zh: 'Domain: Hydraulics', en: 'Domain: Hydraulics', ko: 'Domain: Hydraulics' } },
  { label: 'Water Resources', value: { zh: 'Domain: Water Resources', en: 'Domain: Water Resources', ko: 'Domain: Water Resources' } },
  { label: 'Groundwater', value: { zh: 'Domain: Groundwater', en: 'Domain: Groundwater', ko: 'Domain: Groundwater' } },
  { label: 'Remote Sensing', value: { zh: 'Domain: Remote Sensing', en: 'Domain: Remote Sensing', ko: 'Domain: Remote Sensing' } },
  { label: 'Climate Science', value: { zh: 'Domain: Climate Science', en: 'Domain: Climate Science', ko: 'Domain: Climate Science' } },
  { label: 'Water Quality', value: { zh: 'Domain: Water Quality', en: 'Domain: Water Quality', ko: 'Domain: Water Quality' } }`;

  content = content.replace(/const DOMAIN_OPTIONS: \{ label: string; value: LocalizedLabel \}__BRACKETS__ = \[[\s\S]*?\];/m.source.replace('__BRACKETS__', '\\[\\]'), 
    `const DOMAIN_OPTIONS: { label: string; value: LocalizedLabel }[] = [\n  ${newDomainsStr}\n];`);

  fs.writeFileSync(path, content);
  console.log('SkillUploadModal.tsx cleaned');
}

cleanHydroMonitor();
cleanHydroMap();
cleanIntelligencePanel();
cleanSkillsDashboard();
cleanComputePanel();
cleanSkillUploadModal();
