import React, { useState } from 'react';
import {
  FolderOpen, MessageSquare, Terminal, CloudRain, Droplets, Layers, Zap, Hash,
  Plus, Loader, Thermometer, Wind, BarChart2, Globe, FlaskConical,
  Waves, Mountain, TrendingUp, Map, Satellite,
  AlertTriangle, Calculator, Clock, Grid, ArrowRight,
  Beaker, Building2, Anchor, Flame, Gauge, Recycle, Compass, LineChart,
  Wheat, Route, Snowflake, Boxes, Sparkles as SparklesIcon,
  BarChart3, Brain, PenTool, Layers3, HardDrive, FileOutput,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AppTab, Project } from '../../../types/app';
import { authenticatedFetch } from '../../../utils/api';
import { queueWorkspaceQaDraft } from '../../../utils/workspaceQa';
import { EntryShowcase } from './EntryShowcase';

const ENTRY_SHOWCASE_SEEN_KEY = 'hydroclaw_seen_entry_showcase';

type ProjectDashboardProps = {
  projects: Project[];
  onProjectAction: (project: Project, tab: AppTab) => void;
};

// -----------------------------------------------------------------------
// Auto-Research Workflow Registry
// A workflow = a research objective + the datasets needed + how to present
// -----------------------------------------------------------------------
export type Workflow = {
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
};

const WORKFLOWS: Workflow[] = [
  // ---- Precipitation & Climatology ----
  {
    id: 'clim-precip',
    category: 'Precipitation',
    title: 'Climatological Forcing',
    description: 'Ingest PRISM, CHIRPS, and ERA5 precipitation. Apply quantile mapping bias-correction and generate climatological normals.',
    datasets: ['CHIRPS v2.0', 'ERA5', 'PRISM'],
    outputs: ['Bias-corrected NetCDF', 'Climatological normal maps', 'Monthly anomaly time series'],
    skills: ['hydro-open-meteo-fetch', 'hydro-resample', 'hydro-plot-timeseries'],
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
    skills: ['hydro-open-meteo-fetch', 'hydro-plot-timeseries'],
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
    skills: ['hydro-flood-frequency', 'hydro-plot-timeseries'],
    icon: BarChart3,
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
    skills: ['hydro-open-meteo-fetch', 'hydro-resample', 'hydro-spi-computation', 'hydro-plot-timeseries'],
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
    skills: ['hydro-open-meteo-fetch', 'hydro-mann-kendall', 'hydro-plot-timeseries'],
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
    skills: ['hydro-open-meteo-fetch', 'hydro-plot-timeseries'],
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
    skills: ['hydro-fetch-usgs', 'hydro-qaqc-streamflow', 'hydro-flood-frequency', 'hydro-plot-timeseries'],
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
    skills: ['hydro-qaqc-streamflow', 'hydro-plot-timeseries'],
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
    skills: ['hydro-fetch-usgs', 'hydro-open-meteo-fetch', 'hydro-water-balance', 'hydro-plot-timeseries'],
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
    skills: ['hydro-mann-kendall', 'hydro-plot-timeseries'],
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
    skills: [],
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
    skills: ['hydro-mann-kendall', 'hydro-plot-timeseries'],
    icon: Layers3,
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
    skills: ['hydro-percentile-rank', 'hydro-plot-timeseries'], // soil moisture data is user-supplied: Open-Meteo's archive has it hourly only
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
    skills: ['hydro-fetch-usgs', 'hydro-qaqc-streamflow', 'hydro-open-meteo-fetch'],
    icon: Brain,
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
    skills: ['hydro-open-meteo-fetch'],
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
    skills: [],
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
    skills: ['hydro-open-meteo-fetch'],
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
    skills: [],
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
    // Not a compute skill at all — this maps to the real .agents/skills/
    // hydro-paper-writing (+ hydro-paper-reviewer gate) research-skill
    // library instead, which the agent already discovers correctly per
    // AGENTS.md's "Using Skills" section.
    skills: [],
    icon: PenTool,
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
    // Same story as paper-writing above — real match is the .agents/skills/
    // hydro-analysis-replication research skill, not a compute skill.
    skills: [],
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
    skills: [],
    icon: Wind,
    color: '#0891b2',
    bg: '#ecfeff',
  },

  // ---- Water Quality ----
  {
    id: 'water-quality-loads',
    category: 'Water Quality',
    title: 'Water Quality Constituent Loads',
    description: 'Compute pollutant loads (TSS, TN, TP, nitrate) from USGS water-quality samples paired with continuous discharge using a LOADEST/WRTDS-style regression. Estimate annual loads and long-term trends.',
    datasets: ['USGS NWIS water quality', 'USGS NWIS discharge', 'EPA Water Quality Portal'],
    outputs: ['Load-discharge rating curve', 'Annual load time series', 'Trend significance table'],
    skills: ['hydro-mann-kendall', 'hydro-plot-timeseries'],
    icon: Beaker,
    color: '#0d9488',
    bg: '#ccfbf1',
  },

  // ---- Urban Hydrology ----
  {
    id: 'urban-stormwater-design',
    category: 'Urban Hydrology',
    title: 'Urban Stormwater Design Storms',
    description: 'Derive SCS Type II design storms from IDF curves and route them through a unit-hydrograph/rational-method model to size stormwater infrastructure for a target return period, accounting for basin imperviousness.',
    datasets: ['NOAA Atlas 14 IDF', 'USGS 3DEP DEM', 'NLCD imperviousness/land cover'],
    outputs: ['Design storm hyetographs', 'Peak discharge estimates by return period', 'Unit hydrograph plots'],
    skills: ['hydro-flood-frequency', 'hydro-plot-timeseries'],
    icon: Building2,
    color: '#475569',
    bg: '#f1f5f9',
  },

  // ---- Coastal Hydrology ----
  {
    id: 'coastal-storm-surge',
    category: 'Coastal Hydrology',
    title: 'Coastal Storm Surge & Compound Flooding',
    description: 'Analyze NOAA tide-gauge records for storm-surge extremes and assess compound flooding risk where elevated river discharge and surge peaks coincide during tropical or extratropical storms.',
    datasets: ['NOAA CO-OPS tide gauges', 'USGS NWIS discharge', 'NOAA HURDAT2 storm tracks'],
    outputs: ['Surge extreme value analysis', 'Compound-event timeline', 'Joint probability plot'],
    skills: ['hydro-flood-frequency', 'hydro-plot-timeseries'],
    icon: Anchor,
    color: '#0e7490',
    bg: '#cffafe',
  },

  // ---- Wildfire Hydrology ----
  {
    id: 'wildfire-runoff-response',
    category: 'Wildfire Hydrology',
    title: 'Post-Fire Runoff & Debris-Flow Risk',
    description: 'Compare pre- and post-fire rainfall-runoff response using MTBS burn-severity perimeters and USGS discharge records to flag debris-flow-prone sub-basins in the years following a wildfire.',
    datasets: ['MTBS burn severity', 'USGS NWIS discharge', 'NOAA Atlas 14 IDF'],
    outputs: ['Pre/post-fire hydrograph comparison', 'Burn severity map overlay', 'Debris-flow susceptibility flags'],
    skills: ['hydro-fetch-usgs', 'hydro-qaqc-streamflow', 'hydro-mann-kendall', 'hydro-plot-timeseries'],
    icon: Flame,
    color: '#ea580c',
    bg: '#ffedd5',
  },

  // ---- Reservoir Operations ----
  {
    id: 'reservoir-operations',
    category: 'Reservoir Operations',
    title: 'Reservoir Storage & Release Rule Curves',
    description: 'Reconstruct reservoir storage-elevation-release relationships from USACE/USBR and NID records, and evaluate operations against inflow variability, drawdown targets, and flood-control storage requirements.',
    datasets: ['USACE reservoir data', 'USGS NWIS inflow/outflow', 'National Inventory of Dams (NID)'],
    outputs: ['Rule curve plot', 'Storage-inflow mass balance', 'Drawdown exceedance analysis'],
    skills: ['hydro-plot-timeseries'],
    icon: Gauge,
    color: '#1e40af',
    bg: '#dbeafe',
  },

  // ---- Sediment Transport ----
  {
    id: 'sediment-yield-analysis',
    category: 'Sediment Transport',
    title: 'Suspended Sediment Yield & Transport',
    description: 'Build sediment rating curves from USGS suspended-sediment samples paired with discharge, estimate annual sediment yield, and compare against SSURGO-informed upland erosion potential.',
    datasets: ['USGS NWIS suspended sediment', 'USGS NWIS discharge', 'SSURGO/STATSGO soils'],
    outputs: ['Sediment rating curve', 'Annual sediment yield estimate', 'Yield vs. erosion potential comparison'],
    skills: ['hydro-plot-timeseries'],
    icon: Recycle,
    color: '#92400e',
    bg: '#fef3c7',
  },

  // ---- Climate Teleconnections ----
  {
    id: 'climate-teleconnections',
    category: 'Teleconnections',
    title: 'ENSO / PDO Streamflow Teleconnections',
    description: 'Correlate ONI (ENSO) and PDO climate indices against seasonal streamflow and precipitation anomalies to identify predictable large-scale climate drivers and lead times for a basin.',
    datasets: ['NOAA ONI/PDO indices', 'USGS NWIS streamflow', 'CHIRPS precipitation'],
    outputs: ['Composite anomaly plots by ENSO phase', 'Correlation/lag analysis', 'Predictive skill table'],
    skills: ['hydro-mann-kendall', 'hydro-plot-timeseries'],
    icon: Compass,
    color: '#4338ca',
    bg: '#e0e7ff',
  },

  // ---- Extreme Value Analysis ----
  {
    id: 'nonstationary-flood-frequency',
    category: 'Extreme Value Analysis',
    title: 'Non-Stationary Flood Frequency Analysis',
    description: 'Fit time-varying GEV/LP3 distributions (covariate = year or temperature) to test for non-stationarity in annual flood peaks, contrasting results against the stationary Bulletin 17C assumption.',
    datasets: ['USGS NWIS annual peak flows', 'ERA5 temperature (as covariate)'],
    outputs: ['Stationary vs. non-stationary fit comparison', 'Time-varying return level plot', 'Likelihood ratio test results'],
    skills: ['hydro-fetch-usgs', 'hydro-flood-frequency', 'hydro-mann-kendall', 'hydro-plot-timeseries'],
    icon: LineChart,
    color: '#be123c',
    bg: '#ffe4e6',
  },

  // ---- Agricultural Water ----
  {
    id: 'agricultural-water-demand',
    category: 'Agricultural Water',
    title: 'Irrigation Water Demand & Crop ET',
    description: 'Estimate crop water demand using FAO-56 dual crop coefficients over USDA CropScape fields, and compare against surface-water allocations and groundwater withdrawal records.',
    datasets: ['USDA CropScape (CDL)', 'ERA5/GFS meteorology', 'USGS NWIS irrigation withdrawal'],
    outputs: ['Crop water demand raster', 'Irrigation deficit time series', 'Allocation vs. demand comparison'],
    skills: ['hydro-open-meteo-fetch', 'hydro-plot-timeseries'],
    icon: Wheat,
    color: '#65a30d',
    bg: '#ecfccb',
  },

  // ---- Terrain Analysis ----
  {
    id: 'watershed-delineation',
    category: 'Terrain Analysis',
    title: 'Watershed Delineation & Morphometry',
    description: 'Delineate watershed boundaries and stream networks from DEM-derived flow direction/accumulation, then compute morphometric parameters (relief ratio, drainage density, time of concentration).',
    datasets: ['USGS 3DEP DEM', 'NHDPlus flowlines'],
    outputs: ['Delineated basin boundary', 'Stream network raster', 'Morphometric parameter table'],
    skills: [],
    icon: Route,
    color: '#0f766e',
    bg: '#ccfbf1',
  },

  // ---- Cryosphere ----
  {
    id: 'glacier-meltwater-contribution',
    category: 'Cryosphere',
    title: 'Glacier Meltwater Contribution to Streamflow',
    description: 'Separate glacial meltwater, snowmelt, and rain-driven components of streamflow using hydrograph separation informed by MODIS snow/ice cover extent trends.',
    datasets: ['USGS NWIS discharge', 'MODIS snow/ice cover', 'RGI glacier outlines'],
    outputs: ['Hydrograph component separation', 'Glacier cover trend map', 'Meltwater contribution fraction'],
    skills: ['hydro-baseflow-separation', 'hydro-plot-timeseries'],
    icon: Snowflake,
    color: '#0284c7',
    bg: '#e0f2fe',
  },

  // ---- Groundwater (interaction) ----
  {
    id: 'gw-sw-interaction',
    category: 'Groundwater',
    title: 'Groundwater–Surface Water Interaction',
    description: 'Apply baseflow separation and hydraulic-gradient analysis between well records and adjacent stream gauges to characterize gaining/losing reach behavior across seasons.',
    datasets: ['USGS NWIS groundwater levels', 'USGS NWIS streamflow'],
    outputs: ['Baseflow index time series', 'Gaining/losing reach classification', 'Seasonal gradient plot'],
    skills: ['hydro-fetch-usgs', 'hydro-baseflow-separation', 'hydro-plot-timeseries'],
    icon: Boxes,
    color: '#7c3aed',
    bg: '#ede9fe',
  },
];

const CATEGORIES = [...new Set(WORKFLOWS.map(w => w.category))];

/** Darkens a #rrggbb hex color by `amount` (0-1) — used to build each card's
 *  two-tone icon badge gradient from its single accent color. */
function shadeColor(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.floor(((n >> 16) & 0xff) * (1 - amount)));
  const g = Math.max(0, Math.floor(((n >> 8) & 0xff) * (1 - amount)));
  const b = Math.max(0, Math.floor((n & 0xff) * (1 - amount)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export default function ProjectDashboard({ projects, onProjectAction }: ProjectDashboardProps) {
  const { t } = useTranslation('common');
  const [scaffolding, setScaffolding] = useState<string | null>(null);
  const [scaffoldError, setScaffoldError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showcaseDone, setShowcaseDone] = useState<boolean>(() => {
    try { return !!localStorage.getItem(ENTRY_SHOWCASE_SEEN_KEY); } catch { return true; }
  });
  // Keyed ONLY by real, currently-runnable compute/skills/ IDs (confirmed
  // against each skill's actual skill.json — packages from
  // requiredRuntimePackages where declared, output dirs from params.defaults.
  // output_dir). hydro-fetch-nldas is deliberately excluded: it's registered
  // but its entrypoint file doesn't exist, so it would fail if invoked.
  const SKILL_META: Record<string, { credentials?: string[]; packages: string[]; createsDir?: string[] }> = {
    'hydro-fetch-aorc':          { packages: ['s3fs', 'xarray', 'numpy', 'pandas'], createsDir: ['Data/raw/'] },
    'hydro-open-meteo-fetch':    { packages: [], createsDir: ['Data/raw/'] }, // keyless public API
    'hydro-fetch-usgs':          { packages: [], createsDir: ['Data/raw/'] }, // keyless public API
    'hydro-qaqc-streamflow':     { packages: [], createsDir: ['Data/processed/'] },
    'hydro-resample':            { packages: [], createsDir: ['Data/processed/'] },
    'hydro-baseflow-separation': { packages: ['numpy'], createsDir: ['Analysis/outputs/'] },
    'hydro-flood-frequency':     { packages: ['numpy', 'scipy'], createsDir: ['Analysis/outputs/'] },
    'hydro-mann-kendall':        { packages: ['numpy', 'scipy'], createsDir: ['Analysis/outputs/'] },
    'hydro-percentile-rank':     { packages: [], createsDir: ['Analysis/outputs/'] },
    'hydro-spi-computation':     { packages: ['numpy', 'scipy'], createsDir: ['Analysis/outputs/'] },
    'hydro-water-balance':       { packages: [], createsDir: ['Analysis/outputs/'] },
    'hydro-plot-timeseries':     { packages: ['matplotlib'], createsDir: ['Figures/'] },
  };

  const buildWorkflowPrompt = (wf: Workflow) => {
    const allCreds = [...new Set(wf.skills.flatMap(s => SKILL_META[s]?.credentials ?? []))];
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

    // Every id in wf.skills is a real, currently-runnable compute/skills/
    // entry (verified against the actual registry — see the mapping notes
    // above each workflow). They typically cover only PART of the workflow;
    // whatever's left (model scaffolding, GIS/DEM work, ML training, writing)
    // has no automated skill yet and the agent does it directly.
    const skillPlan = wf.skills.length > 0
      ? wf.skills.map((s, i) => {
          const meta = SKILL_META[s];
          const note = meta?.createsDir?.length ? ` → writes to ${meta.createsDir[0]}` : '';
          return `${i + 1}. ${s}${note}`;
        }).join('\n')
      : '_No registered compute skill automates this workflow yet — every step below is performed directly by the agent (writing and running the analysis code itself), not through a named tool._';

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
## 3. Output

- Write outputs to this project folder (default) — or specify another path: _______________
- Additional format requirements: _______________
${dirBlock}

---

## Analysis Steps

Each id below is a real, registered compute skill (verified against \`compute/skills/\`) — this workflow's automated portion. Anything beyond these steps (model scaffolding, GIS/DEM processing, ML training, writing) has no registered skill yet and is done directly:

${skillPlan}

**Final outputs:** ${wf.outputs.join(', ')}

**Workflow goal:** ${wf.description}

---

Reply with your answers above. I will not fetch data, run code, or write files until you confirm.

---

**Agent instructions (do this before running anything above):**
0. Use HydroClaw's analysis workflow: record my scope answers below with the \`set_scope\` MCP tool, then call \`plan_study\` (with the recipe in workflow_brief.json if there is one, otherwise with steps built from the Analysis Steps below via \`find_tools\`), show me the plan table with the tool chosen for each step and its alternatives, and run it with \`run_plan\` once I confirm. For anything beyond these steps, use \`find_tools\` and prefer an established package via \`run_method\` over writing a method yourself.
1. Parse my reply above into a structured geographic scope: \`{lat_min, lat_max, lon_min, lon_max, crs}\` if I gave a bounding box, or resolve a named basin/state/HUC code to one yourself.
2. For each dataset in section 1, record whether I said it's already available locally (and where) or needs fetching.
3. Write both into this project's \`workflow_brief.json\` — set \`spatial\`, update each entry in \`datasetsStatus\` (\`status: "local"\` with \`location\`, or \`status: "needs_fetch"\`), and set \`scopeConfirmed: true\`.
4. Only after that file is updated, proceed to fetch data / run compute skills. If I left the study region blank or ambiguous, ask me to clarify before writing \`scopeConfirmed: true\` — do not guess a default bounding box.`;
  };

  const handleLaunchSkill = async (wf: Workflow, projectName: string) => {
    setScaffolding(wf.id);
    setScaffoldError(null);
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

      // Persist what this project was launched for as a durable project file —
      // the chat draft below only ever reaches the agent if this exact first
      // session picks it up; any later "+ New Session" in this project, or a
      // session where the draft silently failed to apply, previously had zero
      // record of the workflow's goal, skills, or datasets. Best-effort: don't
      // block launching the workflow if this write fails.
      const projectPath = (project as any).path || (project as any).fullPath;
      if (projectPath) {
        authenticatedFetch('/api/projects/workflow-brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectPath,
            workflow: { id: wf.id, title: wf.title, description: wf.description, skills: wf.skills, datasets: wf.datasets, outputs: wf.outputs },
          }),
        }).catch((err) => console.error('Failed to write workflow brief:', err));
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

  // -----------------------------------------------------------------------
  // Build Your Own — a free-form workflow for research questions the
  // preset registry above doesn't cover. Reuses the same intake/launch
  // pipeline, but the agent is asked to plan its own skill sequence from
  // list_recipes / find_tools and plan_study instead of following a fixed skills list.
  // -----------------------------------------------------------------------
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customGoal, setCustomGoal] = useState('');
  const [customDatasets, setCustomDatasets] = useState('');
  const [customOutputs, setCustomOutputs] = useState('');

  const buildCustomWorkflowPrompt = (title: string, goal: string, datasets: string[], outputs: string[]) => {
    const dataBlock = datasets.length > 0
      ? datasets.map(d =>
          `### ${d}\n- Already downloaded locally? Yes / No\n- If yes, path or mount point: _______________\n- Time range available: _______________`
        ).join('\n\n')
      : '_(No datasets listed yet — tell the agent what you have, or ask it to recommend sources for this goal.)_';

    return `# ${title || 'Custom Workflow'} — Workflow Intake

**Do not start executing until I reply to this form.**

---

## Research Goal

${goal}

## 1. Data Availability

${dataBlock}

## 2. Study Configuration

- Study region: _______________
  (bounding box lon_min,lat_min,lon_max,lat_max — OR — state, HUC code, basin name)
- Time period: _______________ to _______________
- Temporal resolution: Daily / Monthly / Annual
- Any domain-specific parameters: _______________

## 3. Desired Output${outputs.length > 0 ? '' : ' (optional — tell me what final deliverables you want, or ask the agent to propose some)'}

${outputs.length > 0 ? outputs.map(o => `- ${o}`).join('\n') : '- _______________'}
- Write outputs to this project folder (default) — or specify another path: _______________

---

Reply with your answers above. I will not fetch data, run code, or write files until you confirm.

---

**Agent instructions — this is a custom workflow, not a preset:**
1. This goal doesn't map to one of HydroClaw's predefined workflows. Before running anything, check \`list_recipes\`; if none fits, search \`find_tools\` for each step and call \`plan_study\` with custom steps. Show me the plan table (tool per step, why, alternatives in Python/R/JavaScript) and wait for my confirmation of that plan alongside the intake answers below.
2. **Scope Confirmation Gate** — parse my reply into a structured geographic scope (\`{lat_min, lat_max, lon_min, lon_max, crs}\`, or resolve a named basin/state/HUC yourself), record each dataset's local/needs_fetch status, and persist both into this project's \`workflow_brief.json\` (\`spatial\`, \`datasetsStatus\`, \`scopeConfirmed: true\`). If I left the study region blank or ambiguous, ask me to clarify before writing \`scopeConfirmed: true\` — do not guess a default bounding box.
3. Only after the plan is confirmed and the scope gate is satisfied, proceed to fetch data and run compute skills.`;
  };

  const handleLaunchCustom = async () => {
    const title = customTitle.trim() || 'Custom Workflow';
    const goal = customGoal.trim();
    const datasets = customDatasets.split(',').map(s => s.trim()).filter(Boolean);
    const outputs = customOutputs.split(',').map(s => s.trim()).filter(Boolean);
    const workflowId = `custom-${Date.now()}`;
    const projectName = `Hydro-${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom'}`;

    setScaffolding(workflowId);
    setScaffoldError(null);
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
          body: JSON.stringify({ workspaceType: 'new', path: absolutePath, displayName: projectName }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || body.details || `HTTP ${res.status}`);
        }
        const data = await res.json();
        project = data.project || { name: projectName, path: absolutePath } as Project;
      }

      const projectPath = (project as any).path || (project as any).fullPath;
      if (projectPath) {
        authenticatedFetch('/api/projects/workflow-brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectPath,
            workflow: { id: workflowId, title, description: goal, skills: [], datasets, outputs },
          }),
        }).catch((err) => console.error('Failed to write workflow brief:', err));
      }

      queueWorkspaceQaDraft(project!.name, buildCustomWorkflowPrompt(title, goal, datasets, outputs));
      onProjectAction(project!, 'chat');
      setShowCustomForm(false);
      setCustomTitle('');
      setCustomGoal('');
      setCustomDatasets('');
      setCustomOutputs('');
    } catch (e: any) {
      setScaffoldError(`Could not scaffold project: ${e.message}`);
    } finally {
      setScaffolding(null);
    }
  };

  const filtered = activeCategory === 'All' ? WORKFLOWS : WORKFLOWS.filter(w => w.category === activeCategory);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 font-sans text-slate-900 pb-12">

      {/* Hero — a first-run animated showcase plays once (see EntryShowcase),
          then this same static Hero takes its place on every visit after. */}
      {showcaseDone ? (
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
      ) : (
        <EntryShowcase onDone={() => setShowcaseDone(true)} />
      )}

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
                        style={{
                          background: `linear-gradient(135deg, ${wf.color}, ${shadeColor(wf.color, 0.35)})`,
                          boxShadow: `inset 0 1px 1px rgba(255,255,255,0.4), 0 2px 6px ${wf.color}40`,
                        }}
                      >
                        {isLoading
                          ? <Loader className="h-5 w-5 animate-spin text-white" />
                          : <Icon className="h-5 w-5 text-white" />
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
                              <HardDrive className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="text-xs text-slate-600">{d}</span>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Outputs</div>
                          {wf.outputs.map((o, i) => (
                            <div key={i} className="flex items-center gap-1.5 mb-1">
                              <FileOutput className="h-3 w-3 text-slate-400 shrink-0" />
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
                          onClick={() => handleLaunchSkill(wf, projectName)}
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

            {/* Build Your Own — always visible, regardless of category filter */}
            <div className="group rounded-2xl bg-white border-2 border-dashed border-slate-300 hover:border-violet-400 shadow-sm hover:shadow-md transition-all overflow-hidden">
              <div className="p-5 cursor-pointer" onClick={() => setShowCustomForm(v => !v)}>
                <div className="flex items-start gap-4">
                  <div
                    className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"
                    style={{ background: `linear-gradient(135deg, #9333ea, ${shadeColor('#9333ea', 0.35)})`, boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.4), 0 2px 6px #9333ea40' }}
                  >
                    <SparklesIcon className="h-5 w-5 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: '#9333ea' }}>Custom</span>
                      <ArrowRight className={`h-3 w-3 text-slate-400 transition-transform shrink-0 ${showCustomForm ? 'rotate-90' : ''}`} />
                    </div>
                    <h3 className="text-sm font-bold text-slate-800 mt-0.5 leading-tight">Build Your Own</h3>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      Not one of these? Describe your own research goal — the agent plans the skill sequence itself.
                    </p>
                  </div>
                </div>
              </div>

              {showCustomForm && (
                <div className="px-5 pb-5 border-t border-slate-100 pt-4 space-y-3" onClick={e => e.stopPropagation()}>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Title</label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={e => setCustomTitle(e.target.value)}
                      placeholder="e.g. Karst Spring Discharge Recession Analysis"
                      className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Research goal</label>
                    <textarea
                      value={customGoal}
                      onChange={e => setCustomGoal(e.target.value)}
                      placeholder="What question are you trying to answer? What method or hypothesis do you have in mind?"
                      rows={3}
                      className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 focus:border-violet-400 focus:outline-none resize-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Datasets (optional, comma-separated)</label>
                    <input
                      type="text"
                      value={customDatasets}
                      onChange={e => setCustomDatasets(e.target.value)}
                      placeholder="e.g. USGS NWIS discharge, local logger CSV"
                      className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Desired outputs (optional, comma-separated)</label>
                    <input
                      type="text"
                      value={customOutputs}
                      onChange={e => setCustomOutputs(e.target.value)}
                      placeholder="e.g. Recession curve plot, master recession constant"
                      className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      onClick={handleLaunchCustom}
                      disabled={!!scaffolding || !customGoal.trim()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-all disabled:opacity-50"
                      style={{ background: '#9333ea' }}
                    >
                      {scaffolding?.startsWith('custom-') ? <Loader className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                      {scaffolding?.startsWith('custom-') ? 'Scaffolding...' : 'Launch'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
