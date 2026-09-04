import React, { useState } from 'react';
import {
  FolderOpen, MessageSquare, Terminal, CloudRain, Droplets, Layers, Zap, Hash,
  Plus, Loader, Thermometer, Wind, BarChart2, BookOpen, Globe, FlaskConical,
  Waves, Mountain, Activity, TrendingUp, FileText, Database, Map, Satellite,
  AlertTriangle, Calculator, Clock, Grid, ArrowRight
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AppTab, Project } from '../../../types/app';
import { authenticatedFetch } from '../../../utils/api';
import { queueWorkspaceQaDraft } from '../../../utils/workspaceQa';

type ProjectDashboardProps = {
  projects: Project[];
  onProjectAction: (project: Project, tab: AppTab) => void;
};

// -----------------------------------------------------------------------
// Auto-Research Workflow Registry
// A workflow = a research objective + the datasets needed + how to present
// -----------------------------------------------------------------------
const WORKFLOWS: {
  id: string;
  category: string;
  title: string;
  description: string;
  datasets: string[];
  outputs: string[];
  skills: string[];
  icon: React.ElementType;
  color: string;
  bg: string;
}[] = [
  // ---- Precipitation & Climatology ----
  {
    id: 'clim-precip',
    category: 'Precipitation',
    title: 'Climatological Forcing',
    description: 'Ingest PRISM, CHIRPS, and ERA5 precipitation. Apply quantile mapping bias-correction and generate climatological normals.',
    datasets: ['CHIRPS v2.0', 'ERA5', 'PRISM'],
    outputs: ['Bias-corrected NetCDF', 'Climatological normal maps', 'Monthly anomaly time series'],
    skills: ['hydro-fetch-chirps', 'hydro-fetch-era5', 'hydro-bias-correction', 'hydro-maps-output'],
    icon: CloudRain,
    color: '#0284c7',
    bg: '#e0f2fe',
  },
  {
    id: 'precip-intercomp',
    category: 'Precipitation',
    title: 'Precipitation Intercomparison',
    description: 'Compare multiple gridded precipitation products against USGS gauge observations. Compute RMSE, bias, POD/FAR/CSI.',
    datasets: ['CHIRPS', 'STAGE-IV', 'GFS', 'USGS NWIS'],
    outputs: ['Performance metrics table', 'Spatial skill maps', 'Taylor diagrams'],
    skills: ['hydro-fetch-chirps', 'hydro-fetch-usgs', 'precip-intercomparison', 'hydro-maps-output'],
    icon: BarChart2,
    color: '#0891b2',
    bg: '#e0f7fa',
  },
  {
    id: 'idf-curves',
    category: 'Precipitation',
    title: 'IDF Curve Generation',
    description: 'Compute Intensity-Duration-Frequency curves from daily/hourly precipitation records using GEV or Log-Pearson III distribution fitting.',
    datasets: ['NOAA Atlas 14', 'USGS NWIS', 'Local gauge CSV'],
    outputs: ['IDF table (CSV)', 'IDF curves (PNG)', 'Return period estimates'],
    skills: ['hydro-fetch-usgs', 'hydro-frequency-analysis', 'hydro-time-series-plots'],
    icon: Activity,
    color: '#7c3aed',
    bg: '#ede9fe',
  },

  // ---- Drought ----
  {
    id: 'drought-spi',
    category: 'Drought',
    title: 'Drought Indices (SPI / SPEI)',
    description: 'Compute SPI-1 through SPI-24 and SPEI across the CONUS or a custom basin using Gamma/log-logistic distributions.',
    datasets: ['CHIRPS monthly', 'ERA5', 'Local station CSV'],
    outputs: ['SPI/SPEI NetCDF', 'Drought timeline plot', 'Spatial drought maps'],
    skills: ['hydro-fetch-chirps', 'hydro-drought-indices', 'hydro-maps-output', 'hydro-time-series-plots'],
    icon: Droplets,
    color: '#059669',
    bg: '#d1fae5',
  },
  {
    id: 'drought-pdsi',
    category: 'Drought',
    title: 'PDSI & Drought Monitor',
    description: 'Compute Palmer Drought Severity Index and cross-validate against NOAA Drought Monitor polygons. Trend analysis over 40-year period.',
    datasets: ['NOAA Drought Monitor', 'ERA5 temperature', 'PRISM precipitation'],
    outputs: ['PDSI time series', 'Trend analysis report', 'Validation against DM categories'],
    skills: ['hydro-fetch-noaa', 'hydro-fetch-era5', 'hydro-drought-indices', 'hydro-maps-output'],
    icon: AlertTriangle,
    color: '#d97706',
    bg: '#fef3c7',
  },
  {
    id: 'evapotranspiration',
    category: 'Drought',
    title: 'Evapotranspiration Estimation',
    description: 'Estimate reference ET using Penman-Monteith (FAO-56) and Hargreaves methods from GFS temperature/humidity fields. Compare against GLEAM.',
    datasets: ['GFS (TMP, RH, Wind)', 'GLEAM v3', 'SMAP soil moisture'],
    outputs: ['Daily ET raster (NetCDF)', 'ET deficit maps', 'PET vs AET comparison'],
    skills: ['hydro-fetch-era5', 'hydro-et-estimation', 'hydro-maps-output'],
    icon: Thermometer,
    color: '#dc2626',
    bg: '#fee2e2',
  },

  // ---- Surface Hydrology ----
  {
    id: 'streamflow-analysis',
    category: 'Surface Water',
    title: 'Streamflow Frequency Analysis',
    description: 'Fit Log-Pearson III to annual maximum streamflow from USGS NWIS. Compute 2-, 10-, 50-, 100-, 500-year peak flows.',
    datasets: ['USGS NWIS daily discharge'],
    outputs: ['Flow duration curves', 'Flood frequency table', 'Return period plots'],
    skills: ['hydro-fetch-usgs', 'hydro-frequency-analysis', 'hydro-time-series-plots'],
    icon: Waves,
    color: '#0284c7',
    bg: '#dbeafe',
  },
  {
    id: 'rating-curve',
    category: 'Surface Water',
    title: 'Stage-Discharge Rating Curves',
    description: 'Build and validate stage-discharge relationships from USGS instantaneous value records. Detect shifts after flood events.',
    datasets: ['USGS NWIS instantaneous values'],
    outputs: ['Power-law fit parameters', 'Rating curve plot', 'Shift detection report'],
    skills: ['hydro-fetch-usgs', 'hydro-streamflow-analysis', 'hydro-time-series-plots'],
    icon: TrendingUp,
    color: '#0369a1',
    bg: '#e0f2fe',
  },
  {
    id: 'water-balance',
    category: 'Surface Water',
    title: 'Basin Water Balance',
    description: 'Close the water balance (P - ET - Q = dS) for a selected watershed. Quantify residuals and storage changes using GRACE-FO.',
    datasets: ['USGS NWIS streamflow', 'ERA5 precipitation', 'GLEAM ET', 'GRACE-FO TWS'],
    outputs: ['Monthly water balance table', 'Storage anomaly time series', 'Closure error analysis'],
    skills: ['hydro-fetch-usgs', 'hydro-fetch-era5', 'hydro-streamflow-analysis', 'hydro-maps-output'],
    icon: Calculator,
    color: '#0891b2',
    bg: '#ccfbf1',
  },
  {
    id: 'snow-hydrology',
    category: 'Surface Water',
    title: 'Snow Water Equivalent Analysis',
    description: 'Analyze SWE trends from SNOTEL stations and SNODAS gridded product. Compute peak SWE dates and melt rates.',
    datasets: ['NRCS SNOTEL', 'SNODAS', 'MODIS snow cover'],
    outputs: ['SWE climatology map', 'Peak SWE trend plot', 'Snowmelt timing analysis'],
    skills: ['hydro-fetch-noaa', 'hydro-spatial-analysis', 'hydro-maps-output', 'hydro-time-series-plots'],
    icon: Mountain,
    color: '#6366f1',
    bg: '#e0e7ff',
  },

  // ---- Groundwater ----
  {
    id: 'modflow-scaffold',
    category: 'Groundwater',
    title: 'MODFLOW 6 Model Setup',
    description: 'Initialize MODFLOW 6 directory structure with flopy. Define model grid, boundary conditions, and recharge from GFS or PRISM.',
    datasets: ['GFS precipitation', 'USGS groundwater levels', 'Local DEM'],
    outputs: ['MODFLOW 6 input files', 'flopy notebook', 'Initial head distribution'],
    skills: ['hydro-fetch-usgs', 'hydro-spatial-analysis', 'hydro-maps-output'],
    icon: Layers,
    color: '#4f46e5',
    bg: '#ede9fe',
  },
  {
    id: 'aquifer-analysis',
    category: 'Groundwater',
    title: 'Aquifer Level Trend Analysis',
    description: 'Download multi-decadal groundwater level records from USGS NWIS. Compute linear trends, seasonal decomposition, and GRACE comparison.',
    datasets: ['USGS NWIS groundwater', 'GRACE-FO TWS anomalies'],
    outputs: ['Trend maps', 'Seasonal decomposition plots', 'GRACE vs well comparison'],
    skills: ['hydro-fetch-usgs', 'hydro-streamflow-analysis', 'hydro-maps-output', 'hydro-time-series-plots'],
    icon: Database,
    color: '#7c3aed',
    bg: '#f5f3ff',
  },
  {
    id: 'soil-moisture',
    category: 'Groundwater',
    title: 'Soil Moisture Monitoring',
    description: 'Retrieve SMAP L3 daily soil moisture and compare against GFS SOILW model output. Compute root-zone deficit index.',
    datasets: ['SMAP L3 (NASA Earthdata)', 'GFS SOILW', 'ERA5 volumetric soil water'],
    outputs: ['Soil moisture anomaly maps', 'Root-zone deficit index', 'SMAP vs GFS scatter'],
    skills: ['hydro-fetch-era5', 'hydro-drought-indices', 'hydro-maps-output'],
    icon: Grid,
    color: '#16a34a',
    bg: '#dcfce7',
  },

  // ---- ML / Forecasting ----
  {
    id: 'ml-streamflow-forecast',
    category: 'Forecasting',
    title: 'ML Streamflow Forecasting',
    description: 'Train LSTM or Random Forest model on USGS discharge + ERA5 meteorological forcings. Evaluate with NSE, KGE, and PBIAS.',
    datasets: ['USGS NWIS', 'ERA5 daily forcings'],
    outputs: ['Trained model (joblib)', 'Forecast skill metrics', 'Hydrograph comparison plots'],
    skills: ['hydro-fetch-usgs', 'hydro-fetch-era5', 'piml-forecasting'],
    icon: Activity,
    color: '#dc2626',
    bg: '#fef2f2',
  },
  {
    id: 'seasonal-forecast',
    category: 'Forecasting',
    title: 'Seasonal Outlook (ESP)',
    description: 'Ensemble Streamflow Prediction using historical meteorology to generate probabilistic seasonal flow volumes.',
    datasets: ['USGS NWIS', 'Historical ERA5 ensemble'],
    outputs: ['Exceedance probability curves', 'Tercile forecast maps', 'Skill score vs climatology'],
    skills: ['hydro-fetch-usgs', 'hydro-fetch-era5', 'piml-forecasting'],
    icon: Clock,
    color: '#b45309',
    bg: '#fef9c3',
  },
  {
    id: 'climate-impact',
    category: 'Forecasting',
    title: 'Climate Change Impact',
    description: 'Downscale CMIP6 precipitation and temperature projections to watershed scale. Assess future flood/drought frequency shifts.',
    datasets: ['CMIP6 (SSP2-4.5, SSP5-8.5)', 'PRISM baseline', 'USGS historical discharge'],
    outputs: ['Delta change maps', 'Flood/drought frequency shift table', 'Uncertainty envelopes'],
    skills: ['hydro-fetch-era5', 'hydro-fetch-usgs', 'piml-forecasting', 'hydro-maps-output'],
    icon: Globe,
    color: '#0891b2',
    bg: '#e0f7fa',
  },

  // ---- Remote Sensing ----
  {
    id: 'remote-sensing-et',
    category: 'Remote Sensing',
    title: 'MODIS ET & Vegetation',
    description: 'Process MODIS MOD16A2 ET and MOD13A2 NDVI to analyze vegetation-water stress relationships and seasonal patterns.',
    datasets: ['MODIS MOD16A2', 'MODIS MOD13A2', 'GLEAM v3'],
    outputs: ['Annual ET maps', 'NDVI-ET correlation analysis', 'Vegetation stress index'],
    skills: ['hydro-et-estimation', 'hydro-spatial-analysis', 'hydro-maps-output'],
    icon: Satellite,
    color: '#0284c7',
    bg: '#e0f2fe',
  },
  {
    id: 'flood-mapping',
    category: 'Remote Sensing',
    title: 'Flood Extent Mapping',
    description: 'Map flood extents using Sentinel-1 SAR backscatter change detection and validate against USGS peak flow records.',
    datasets: ['Sentinel-1 SAR (Copernicus)', 'USGS NWIS peak flows', 'NWM flood polygons'],
    outputs: ['Flood extent GeoTIFF', 'Inundation depth estimate', 'Validation accuracy report'],
    skills: ['hydro-fetch-usgs', 'hydro-spatial-analysis', 'hydro-maps-output', 'hydro-analysis-replication'],
    icon: Map,
    color: '#1d4ed8',
    bg: '#dbeafe',
  },

  // ---- Scientific Synthesis ----
  {
    id: 'paper-writing',
    category: 'Scientific Writing',
    title: 'Research Paper Draft',
    description: 'Read all analysis outputs in the project directory and draft a full manuscript targeting WRR, JHM, HESS, or GRL. Includes equations, dataset citations, and figure captions.',
    datasets: ['All project outputs (auto-read)'],
    outputs: ['main.tex (LaTeX)', 'references.bib', 'Supplementary material'],
    skills: ['hydro-analysis-replication', 'academic-researcher'],
    icon: BookOpen,
    color: '#7c3aed',
    bg: '#f5f3ff',
  },
  {
    id: 'analysis-replication',
    category: 'Scientific Writing',
    title: 'Analysis Replication Engine',
    description: 'Provide an existing analysis script and a new dataset or basin. The agent scans both, maps variables, adapts code, and runs it — showing you the diff before executing.',
    datasets: ['Existing project script', 'New target dataset'],
    outputs: ['Adapted Python script', 'Replication report', 'Diff of changes'],
    skills: ['hydro-analysis-replication', 'academic-researcher'],
    icon: FlaskConical,
    color: '#059669',
    bg: '#d1fae5',
  },
  {
    id: 'wind-analysis',
    category: 'Precipitation',
    title: 'Wind & Orographic Precipitation',
    description: 'Analyze GFS wind fields and orographic enhancement of precipitation using terrain slope and aspect from DEM data.',
    datasets: ['GFS (UGRD, VGRD)', 'SRTM DEM', 'PRISM precipitation'],
    outputs: ['Wind rose plots', 'Orographic enhancement maps', 'Windward/leeward analysis'],
    skills: ['hydro-fetch-era5', 'hydro-spatial-analysis', 'hydro-maps-output'],
    icon: Wind,
    color: '#0891b2',
    bg: '#ecfeff',
  },
];

const CATEGORIES = [...new Set(WORKFLOWS.map(w => w.category))];

export default function ProjectDashboard({ projects, onProjectAction }: ProjectDashboardProps) {
  const { t } = useTranslation('common');
  const [scaffolding, setScaffolding] = useState<string | null>(null);
  const [scaffoldError, setScaffoldError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const SKILL_META: Record<string, { credentials?: string[]; packages: string[]; createsDir?: string[] }> = {
    'hydro-fetch-aorc':              { packages: ['boto3', 's3fs', 'xarray'], createsDir: ['Data/raw/aorc/'] },
    'hydro-fetch-nldas':             { credentials: ['NASA Earthdata login (~/.netrc — free at urs.earthdata.nasa.gov)'], packages: ['requests', 'xarray'], createsDir: ['Data/raw/nldas/'] },
    'hydro-fetch-chirps':            { packages: ['requests', 'ftplib', 'xarray'], createsDir: ['Data/raw/chirps/'] },
    'hydro-fetch-era5':              { credentials: ['CDS API key (free at cds.climate.copernicus.eu → ~/.cdsapirc)'], packages: ['cdsapi', 'xarray'], createsDir: ['Data/raw/era5/'] },
    'hydro-fetch-usgs':              { packages: ['requests'], createsDir: ['Data/raw/usgs/'] },
    'hydro-fetch-noaa':              { credentials: ['NOAA CDO token (optional — free at www.ncdc.noaa.gov/cdo-web/token)'], packages: ['requests'], createsDir: ['Data/raw/noaa/'] },
    'hydro-bias-correction':         { packages: ['numpy', 'scipy', 'xarray', 'scikit-learn'], createsDir: ['Data/processed/'] },
    'hydro-et-estimation':           { packages: ['numpy', 'scipy', 'xarray', 'pandas'], createsDir: ['Analysis/outputs/et0/'] },
    'hydro-frequency-analysis':      { packages: ['numpy', 'scipy', 'pandas', 'matplotlib'], createsDir: ['Analysis/outputs/extremes/', 'Figures/'] },
    'hydro-drought-indices':         { packages: ['numpy', 'scipy', 'xarray', 'pandas'], createsDir: ['Analysis/outputs/drought/'] },
    'hydro-trend-statistics':        { packages: ['numpy', 'scipy', 'pandas', 'pymannkendall'], createsDir: ['Analysis/outputs/trends/'] },
    'hydro-spectral-intermittency':  { packages: ['numpy', 'scipy', 'pandas', 'matplotlib'], createsDir: ['Analysis/outputs/spectral/'] },
    'hydro-spatial-domain':          { packages: ['numpy', 'geopandas', 'shapely', 'xarray', 'scipy'], createsDir: ['Data/processed/clipped/'] },
    'hydro-maps-output':             { packages: ['matplotlib', 'cartopy', 'numpy', 'xarray'], createsDir: ['Figures/maps/'] },
    'hydro-time-series-plots':       { packages: ['matplotlib', 'pandas', 'numpy'], createsDir: ['Figures/timeseries/'] },
    'hydro-streamflow-analysis':     { packages: ['numpy', 'scipy', 'pandas', 'matplotlib'], createsDir: ['Analysis/outputs/streamflow/'] },
    'hydro-spatial-analysis':        { packages: ['numpy', 'geopandas', 'rasterio', 'xarray'], createsDir: ['Data/processed/'] },
    'precip-intercomparison':        { packages: ['numpy', 'scipy', 'xarray', 'pandas', 'matplotlib'], createsDir: ['Analysis/outputs/intercomp/'] },
    'piml-forecasting':              { packages: ['scikit-learn', 'torch', 'numpy', 'pandas', 'xarray'], createsDir: ['Analysis/outputs/forecast/'] },
    'hydro-analysis-replication':    { packages: ['numpy', 'scipy', 'xarray', 'pandas'], createsDir: [] },
  };

  const buildWorkflowPrompt = (wf: typeof WORKFLOWS[0]) => {
    const allCreds = [...new Set(wf.skills.flatMap(s => SKILL_META[s]?.credentials ?? []))];
    const allPkgs = [...new Set(wf.skills.flatMap(s => SKILL_META[s]?.packages ?? []))];
    const allDirs = [...new Set(wf.skills.flatMap(s => SKILL_META[s]?.createsDir ?? []))];

    const credBlock = allCreds.length > 0
      ? `\n## Credentials Needed\n${allCreds.map(c => `- ${c}\n  Already configured? Yes / No / Need help`).join('\n')}\n`
      : '';

    const dataBlock = wf.datasets.map(d =>
      `### ${d}\n- Already downloaded locally? Yes / No\n- If yes, path or mount point: _______________\n- Time range available: _______________`
    ).join('\n\n');

    const dirBlock = allDirs.length > 0
      ? `\nThe following directories will be created inside this project:\n${allDirs.map(d => `  ${d}`).join('\n')}`
      : '';

    const skillPlan = wf.skills.map((s, i) => {
      const meta = SKILL_META[s];
      const note = meta?.createsDir?.length ? ` → writes to ${meta.createsDir[0]}` : '';
      return `${i + 1}. \`${s}\`${note}`;
    }).join('\n');

    return `# ${wf.title} — Workflow Intake

**Do not start executing until I reply to this form.**

---

## 1. Data Availability

For each required dataset, tell me if you already have it and where:

${dataBlock}

## 2. Study Configuration

- Study region: _______________
  (bounding box lon_min,lat_min,lon_max,lat_max — OR — state, HUC code, basin name)
- Time period: _______________ to _______________
- Temporal resolution: Daily / Monthly / Annual
- Any domain-specific parameters: _______________
${credBlock}
## 3. Environment

- Python environment: _______________ (conda env name, venv path, or "system")
- Packages already installed? ${allPkgs.join(', ')}
  Yes / No / Partially — list what's missing: _______________

## 4. Output

- Write outputs to this project folder (default) — or specify another path: _______________
- Additional format requirements: _______________
${dirBlock}

---

## Execution Plan

Once you confirm the above, I will run:

${skillPlan}

**Final outputs:** ${wf.outputs.join(', ')}

**Workflow goal:** ${wf.description}

---

Reply with your answers above. I will not fetch data, run code, or write files until you confirm.`;
  };

  const handleLaunchSkill = async (workflowId: string, projectName: string) => {
    setScaffolding(workflowId);
    setScaffoldError(null);
    const wf = WORKFLOWS.find(w => w.id === workflowId)!;
    try {
      let project: Project | undefined = projects.find(p => p.name === projectName);

      if (!project) {
        const rootRes = await authenticatedFetch('/api/projects/workspace-root');
        let workspaceRoot = '';
        if (rootRes.ok) {
          const rootData = await rootRes.json();
          workspaceRoot = rootData.root || rootData.workspaceRoot || rootData.path || '';
        }
        if (!workspaceRoot) {
          throw new Error('Could not determine workspace root. Configure it in Settings.');
        }

        const sep = workspaceRoot.includes('\\\\') ? '\\\\' : '/';
        const absolutePath = `${workspaceRoot}${sep}${projectName}`;

        const res = await authenticatedFetch('/api/projects/create-workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceType: 'new',
            path: absolutePath,
            displayName: projectName,
          }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || body.details || `HTTP ${res.status}`);
        }
        const data = await res.json();
        project = data.project || { name: projectName, path: absolutePath } as Project;
      }

      // Queue the workflow prompt as a chat draft — the Agent tab picks it up automatically
      queueWorkspaceQaDraft(project!.name, buildWorkflowPrompt(wf));

      // Route directly to the Agent (chat) tab — NOT the data catalog
      onProjectAction(project!, 'chat');
    } catch (e: any) {
      setScaffoldError(`Could not scaffold project: ${e.message}`);
    } finally {
      setScaffolding(null);
    }
  };

  const filtered = activeCategory === 'All' ? WORKFLOWS : WORKFLOWS.filter(w => w.category === activeCategory);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 font-sans text-slate-900 pb-12">

      {/* Hero */}
      <div className="relative overflow-hidden bg-white border-b border-slate-200">
        <div className="absolute inset-0 bg-gradient-to-br from-sky-50 to-emerald-50 opacity-50" />
        <div className="relative z-10 px-8 py-12 max-w-7xl mx-auto">
          <h1 className="text-4xl font-extrabold tracking-tight text-slate-800 mb-3">
            HydroClaw <span className="text-sky-600 font-light">Workspaces</span>
          </h1>
          <p className="text-base text-slate-500 max-w-3xl leading-relaxed">
            Each workflow scaffolds a dedicated project directory, loads the required datasets, executes the analysis, and produces publication-ready outputs. The agent reads your data, runs the code, and presents results — you review and approve.
          </p>
        </div>
      </div>

      <div className="px-8 py-8 max-w-7xl mx-auto">

        {/* Auto-Research Workflows */}
        <div className="mb-12">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <Zap className="h-5 w-5 text-amber-500" /> Auto-Research Workflows
              <span className="ml-2 text-sm font-normal text-slate-400">{WORKFLOWS.length} workflows</span>
            </h2>
          </div>

          {/* Category filter tabs */}
          <div className="flex gap-2 flex-wrap mb-6">
            {['All', ...CATEGORIES].map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all border ${
                  activeCategory === cat
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {scaffoldError && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{scaffoldError}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map(wf => {
              const Icon = wf.icon;
              const isExpanded = expandedId === wf.id;
              const isLoading = scaffolding === wf.id;
              const projectName = `Hydro-${wf.id.replace(/-/g, '_')}`;
              return (
                <div
                  key={wf.id}
                  className="group rounded-2xl bg-white border border-slate-200 shadow-sm hover:shadow-md transition-all overflow-hidden"
                >
                  {/* Card header — always visible */}
                  <div className="p-5 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : wf.id)}>
                    <div className="flex items-start gap-4">
                      <div
                        className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"
                        style={{ background: wf.bg }}
                      >
                        {isLoading
                          ? <Loader className="h-5 w-5 animate-spin" style={{ color: wf.color }} />
                          : <Icon className="h-5 w-5" style={{ color: wf.color }} />
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: wf.color }}>{wf.category}</span>
                          <ArrowRight className={`h-3 w-3 text-slate-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800 mt-0.5 leading-tight">{wf.title}</h3>
                        <p className="text-xs text-slate-500 mt-1 leading-relaxed line-clamp-2">{wf.description}</p>
                      </div>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="px-5 pb-5 border-t border-slate-100 pt-4">
                      <div className="grid grid-cols-2 gap-4 mb-4">
                        <div>
                          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Datasets</div>
                          {wf.datasets.map((d, i) => (
                            <div key={i} className="flex items-center gap-1.5 mb-1">
                              <Database className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="text-xs text-slate-600">{d}</span>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Outputs</div>
                          {wf.outputs.map((o, i) => (
                            <div key={i} className="flex items-center gap-1.5 mb-1">
                              <FileText className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="text-xs text-slate-600">{o}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex flex-wrap gap-1 flex-1">
                          {wf.skills.map(s => (
                            <span key={s} className="text-[10px] text-slate-500 font-mono bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">{s}</span>
                          ))}
                        </div>
                        <button
                          onClick={() => handleLaunchSkill(wf.id, projectName)}
                          disabled={!!scaffolding}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-all disabled:opacity-50"
                          style={{ background: wf.color }}
                        >
                          {isLoading ? <Loader className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                          {isLoading ? 'Scaffolding...' : 'Launch'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Projects List */}
        <div>
          <h2 className="text-xl font-bold text-slate-800 mb-6">Your Projects</h2>
          {projects.length === 0 ? (
            <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 bg-slate-50">
              <FolderOpen className="h-12 w-12 text-slate-400 mx-auto mb-4" />
              <h3 className="text-lg font-medium text-slate-800 mb-2">No active projects found</h3>
              <p className="text-slate-500 text-sm">Click any workflow above to scaffold a project automatically.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {projects.map((project) => (
                <article key={project.name} className="flex flex-col md:flex-row gap-6 p-6 rounded-2xl bg-white border border-slate-200 shadow-sm">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <FolderOpen className="h-5 w-5 text-slate-400" />
                      <h3 className="text-xl font-bold text-slate-800">{project.name}</h3>
                    </div>
                    <p className="text-sm text-slate-500 truncate" title={project.path}>{project.path}</p>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold bg-sky-600 text-white hover:bg-sky-700 transition-colors shadow-sm"
                      onClick={() => onProjectAction(project, 'hydroworkspace' as AppTab)}
                    >
                      <Layers className="h-4 w-4" /> Open Workspace
                    </button>
                    <button
                      className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
                      onClick={() => onProjectAction(project, 'chat')}
                    >
                      <MessageSquare className="h-4 w-4" /> Agent Chat
                    </button>
                    <button
                      className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
                      onClick={() => onProjectAction(project, 'files')}
                    >
                      <FolderOpen className="h-4 w-4" /> Files
                    </button>
                    <button
                      className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
                      onClick={() => onProjectAction(project, 'shell')}
                    >
                      <Terminal className="h-4 w-4" /> Shell
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
