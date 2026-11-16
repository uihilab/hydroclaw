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
    description: 'Ice-melt share of summer flow, snow-cover decline from gap-filled MODIS, and OGGM glacier mass balance and runoff for the RGI glaciers in the basin.',
    datasets: ['USGS NWIS discharge', 'MODIS snow/ice cover', 'RGI glacier outlines', 'OGGM'],
    outputs: ['Hydrograph component separation', 'Glacier cover trend map', 'Meltwater contribution fraction'],
    skills: ['hydro-baseflow-separation', 'hydro-plot-timeseries'],
    icon: Snowflake,
    color: '#0284c7',
    bg: '#e0f2fe',
  },

  {
    id: 'water-supply-forecast',
    category: 'Cryosphere',
    title: 'Seasonal Water-Supply Forecast from Snowpack',
    description: 'April–July streamflow volume forecast from 1 April SWE and precipitation at SNOTEL stations by principal-components regression, with hindcast skill.',
    datasets: ['NRCS SNOTEL', 'USGS NWIS discharge'],
    outputs: ['Forecast volume with interval', 'Hindcast skill table', 'Observed vs forecast plot'],
    skills: ['hydro-run-python'],
    icon: Snowflake,
    color: '#0284c7',
    bg: '#e0f2fe',
  },

  // ---- Flash Floods ----
  {
    id: 'flash-flood-event',
    category: 'Flash Floods',
    title: 'Flash Flood Event Analysis',
    description: 'Radar rainfall (MRMS), rise rates and flashiness, antecedent rain and NWS flood categories at the gauges of a flash-flood event, with storm reports.',
    datasets: ['MRMS QPE', 'USGS instantaneous discharge and stage', 'NWS flood categories'],
    outputs: ['Basin rainfall and hydrographs', 'Event metrics table', 'Flood-category exceedances'],
    skills: ['hydro-fetch-usgs', 'hydro-run-python'],
    icon: Zap,
    color: '#dc2626',
    bg: '#fee2e2',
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
  // ---- Models ----
  {
    id: 'nwm-streamflow-evaluation',
    category: 'Models',
    title: 'National Water Model Retrospective Evaluation',
    description: 'NWM v3.0 retrospective (1979-2023) against USGS discharge at one or more gauges: seasonal KGE, NSE and bias with water-year bootstrap intervals, flow-duration curves, peak magnitude and timing errors, and 7-day low flows (7Q10). No container; data from the NWM retrospective archive and NWIS.',
    datasets: ['NOAA NWM v3.0 retrospective', 'USGS NWIS daily and instantaneous discharge'],
    outputs: ['Seasonal skill with confidence intervals', 'Observed and NWM flow-duration curves', 'Peak and timing error table', '7Q10 comparison'],
    skills: ['hydro-plot-timeseries'],
    icon: Gauge,
    color: '#0369a1',
    bg: '#e0f2fe',
  },
  {
    id: 'nwm-flood-forecast',
    category: 'Models',
    title: 'National Water Model Flood Forecasts at Gauges',
    description: 'Current NWM short- and medium-range forecasts at a gauge against NWS action, minor, moderate and major categories and observed discharge: forecast hydrographs, predicted and observed exceedance timing and, with a study period and an archive of past forecasts, lead-time skill against persistence. No container.',
    datasets: ['NOAA NWM operational forecasts', 'NWS NWPS flood categories', 'USGS NWIS instantaneous values'],
    outputs: ['Forecast hydrograph with category lines', 'Exceedance timing table', 'Skill by lead time (with an archive)'],
    skills: ['hydro-plot-timeseries'],
    icon: AlertTriangle,
    color: '#b91c1c',
    bg: '#fee2e2',
  },
  {
    id: 'nextgen-basin-simulation',
    category: 'Models',
    title: 'NextGen Basin Simulation (CFE + NOAH-OWP-Modular)',
    description: 'Hydrofabric v2.2 subset for a gauge, AORC hourly forcing, a CFE and NOAH-OWP-Modular realization (SNOW-17 where snow matters), the ngen run and t-route routing, scored against USGS and the NWM retrospective. ngen and t-route run in the CIROH NextGen In A Box container image (4.7 GB download); its adapter is not yet tested.',
    datasets: ['NextGen hydrofabric v2.2', 'AORC forcing', 'USGS NWIS discharge', 'NWM v3.0 retrospective'],
    outputs: ['Routed hydrograph at the gauge', 'NextGen vs NWM skill with intervals', 'Flow-duration curves', 'Hydrofabric map'],
    skills: ['hydro-plot-timeseries'],
    icon: Layers3,
    color: '#0f766e',
    bg: '#ccfbf1',
  },
  {
    id: 'snow17-calibration',
    category: 'Models',
    title: 'SNOW-17 Calibration at SNOTEL Stations',
    description: 'SNOW-17 forced by station precipitation and temperature, calibrated by DDS (SCE-UA as a check) on part of the record and evaluated on held-out years: SWE skill against the default parameters, peak SWE, peak date and melt-out errors, and Morris parameter sensitivity. Each SNOW-17 run uses the NextGen In A Box container image (4.7 GB download), about 10 s per run, so calibration takes hours.',
    datasets: ['NRCS SNOTEL'],
    outputs: ['Calibrated parameters and trace', 'Held-out SWE skill', 'Peak SWE and melt-out errors', 'Parameter sensitivity'],
    skills: ['hydro-plot-timeseries'],
    icon: Snowflake,
    color: '#0284c7',
    bg: '#e0f2fe',
  },
  {
    id: 'glacier-projections',
    category: 'Models',
    title: 'Glacier Projections to 2100 under CMIP6 (OGGM)',
    description: 'Finds the basin\'s glaciers by intersecting the basin with RGI outlines, then runs OGGM for three scenarios and five CMIP6 models (ISIMIP3b bias-adjusted) to 2100: volume, area, mass balance, runoff, peak-water year and ensemble spread, with the raw CMIP6 climate signal over the glaciers. OGGM runs in its container image (0.8 GB download) and downloads its glacier data.',
    datasets: ['RGI 6.2 outlines', 'Hugonnet et al. 2021 geodetic mass balance', 'CMIP6 (ISIMIP3b)', 'OGGM'],
    outputs: ['Glacier map', 'Volume, area and runoff projections with spread', 'Peak-water year by scenario', 'Mass-balance history'],
    skills: ['hydro-plot-timeseries'],
    icon: Mountain,
    color: '#0e7490',
    bg: '#cffafe',
  },
  {
    id: 'pygem-glacier-projections',
    category: 'Models',
    title: 'Glacier Projections with Bayesian PyGEM',
    description: 'Finds the basin\'s glaciers from RGI outlines, calibrates PyGEM mass-balance parameters by MCMC against geodetic mass balance, and projects mass, area and runoff to 2100 for four scenarios and eight CMIP6 models with the posterior ensemble, checked against OGGM. PyGEM runs in its container image (about 16 GB); its adapter is not yet tested.',
    datasets: ['RGI 6.0 outlines', 'Hugonnet et al. 2021 geodetic mass balance', 'CMIP6', 'PyGEM', 'OGGM'],
    outputs: ['Posterior parameter distributions', 'Projections with climate and parameter spread', 'Peak-water year by scenario', 'PyGEM vs OGGM'],
    skills: ['hydro-plot-timeseries'],
    icon: Mountain,
    color: '#4338ca',
    bg: '#e0e7ff',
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

export default function ProjectDashboard({ projects, onProjectAction, compact = false }: ProjectDashboardProps & { compact?: boolean }) {
  const { t } = useTranslation('common');
  const [scaffolding, setScaffolding] = useState<string | null>(null);
  const [scaffoldError, setScaffoldError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showcaseDone, setShowcaseDone] = useState<boolean>(() => {
    try { return !!localStorage.getItem(ENTRY_SHOWCASE_SEEN_KEY); } catch { return true; }
  });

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

      // Open the study at its Scope step: the place and period are set on the
      // map there, then the plan is built and run from the Study page. Nothing
      // is pasted into the agent; it is asked only when the user chooses to.
      onProjectAction(project!, 'researchlab');
    } catch (e: any) {
      setScaffoldError(`Could not scaffold project: ${e.message}`);
    } finally {
      setScaffolding(null);
    }
  };

  // -----------------------------------------------------------------------
  // Build Your Own — a free-form workflow for research questions the
  // preset registry above doesn't cover. It opens the same Study page; the
  // plan is built there from any capability of the method graph.
  // -----------------------------------------------------------------------
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customGoal, setCustomGoal] = useState('');
  const [customDatasets, setCustomDatasets] = useState('');
  const [customOutputs, setCustomOutputs] = useState('');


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

      onProjectAction(project!, 'researchlab');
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
    <div className={`h-full overflow-y-auto pb-12 ${compact ? 'hc-flat bg-background text-foreground' : 'bg-slate-50 font-sans text-slate-900'}`}>

      {/* Hero — a first-run animated showcase plays once (see EntryShowcase),
          then this same static Hero takes its place on every visit after. */}
      {compact ? null : showcaseDone ? (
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
