import React, { useState, useEffect } from 'react';
import { Download, X, Folder, File, Activity, MessageSquare, Play, Database, CheckCircle, Circle, AlertCircle, RefreshCw, BarChart2, BookOpen, Search, Loader2 } from 'lucide-react';
import type { Project } from '../../types/app';
import { SwarmPanel } from './SwarmPanel';
import { RetrievalTools } from './RetrievalTools';

interface HydroProjectWorkspaceProps {
  project: Project;
  onSwitchTab?: (tab: string) => void;
}

interface DataSource {
  id: string;
  name: string;
  category: string;
  coverage: string;
  access: 'api' | 'download' | 'local';
  temporal: string;
  resolution: string;
  description: string;
  providerName?: string;
  providerUrl?: string;
  citation?: string;
  endpoint?: string;
  params?: { label: string; key: string; placeholder: string; required: boolean }[];
  downloadUrl?: string;
}

const DATA_SOURCES: DataSource[] = [
  // PRECIPITATION
  { id: 'chirps_v2', name: 'CHIRPS v2.0', category: 'precipitation', coverage: 'Global', access: 'download', temporal: '1981-present', resolution: '0.05 deg', description: 'Climate Hazards Group InfraRed Precipitation with Station data. Widely used for drought monitoring and SPI computation.', providerName: 'Climate Hazards Center', downloadUrl: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/' },
  { id: 'gpm_imerg', name: 'GPM IMERG Final', category: 'precipitation', coverage: 'Global', access: 'api', temporal: '2000-present', resolution: '0.1 deg', description: 'Integrated Multi-satellitE Retrievals for GPM. Near-real-time and research-quality precipitation.', providerName: 'NASA', endpoint: '/api/gpm/imerg', params: [{label: 'Start Date', key: 'start', placeholder: 'YYYY-MM-DD', required: true}, {label: 'End Date', key: 'end', placeholder: 'YYYY-MM-DD', required: true}, {label: 'Lat/Lon Bbox', key: 'bbox', placeholder: 'minLon,minLat,maxLon,maxLat', required: true}] },
  { id: 'persiann_cdr', name: 'PERSIANN-CDR', category: 'precipitation', coverage: 'Global', access: 'download', temporal: '1983-present', resolution: '0.25 deg', description: 'Precipitation Estimation from Remotely Sensed Information using Artificial Neural Networks - Climate Data Record.', providerName: 'CHRS', downloadUrl: 'https://chrsdata.eng.uci.edu/' },
  { id: 'trmm_3b42', name: 'TRMM 3B42', category: 'precipitation', coverage: 'Tropics', access: 'download', temporal: '1998-2019', resolution: '0.25 deg', description: 'Tropical Rainfall Measuring Mission multi-satellite precipitation product.', providerName: 'NASA', downloadUrl: 'https://disc.gsfc.nasa.gov/' },
  { id: 'era5_precip', name: 'ERA5 Precipitation', category: 'precipitation', coverage: 'Global', access: 'api', temporal: '1940-present', resolution: '0.25 deg', description: 'ECMWF ERA5 reanalysis hourly precipitation on single levels. Requires CDS API key.', providerName: 'Copernicus', endpoint: '/api/cds/era5', params: [{label: 'Year(s)', key: 'year', placeholder: 'e.g. 2020', required: true}, {label: 'Bbox', key: 'bbox', placeholder: 'N,W,S,E', required: true}] },
  { id: 'merra2_precip', name: 'MERRA-2 Precipitation', category: 'precipitation', coverage: 'Global', access: 'download', temporal: '1980-present', resolution: '0.5 deg', description: 'Modern-Era Retrospective analysis for Research and Applications v2 precipitation flux.', providerName: 'NASA GES DISC', downloadUrl: 'https://disc.gsfc.nasa.gov/' },
  { id: 'prism', name: 'PRISM', category: 'precipitation', coverage: 'USA', access: 'download', temporal: '1895-present', resolution: '800m', description: 'Parameter-elevation Regressions on Independent Slopes Model. Gold standard for US gridded climate.', providerName: 'Oregon State University', downloadUrl: 'https://prism.oregonstate.edu/' },
  { id: 'daymet', name: 'DAYMET', category: 'precipitation', coverage: 'N.America', access: 'download', temporal: '1980-present', resolution: '1km', description: 'Daily surface weather data including precipitation, temperature on a 1km grid.', providerName: 'ORNL DAAC', downloadUrl: 'https://daymet.ornl.gov/' },
  { id: 'stage_iv', name: 'Stage IV QPE', category: 'precipitation', coverage: 'USA', access: 'download', temporal: '2002-present', resolution: '4km', description: 'NCEP Stage IV Multi-Sensor Quantitative Precipitation Estimate. Gauge-radar merged.', providerName: 'NCEP/EMC', downloadUrl: 'https://www.emc.ncep.noaa.gov/mmb/ylin/pcpanl/stage4/' },
  { id: 'cru_ts', name: 'CRU TS', category: 'precipitation', coverage: 'Global', access: 'download', temporal: '1901-present', resolution: '0.5 deg', description: 'Climatic Research Unit gridded Time Series. Long-record climate variables.', providerName: 'University of East Anglia', downloadUrl: 'https://crudata.uea.ac.uk/cru/data/hrg/' },

  // STREAMFLOW & RIVER
  { id: 'usgs_nwis_stream', name: 'USGS NWIS Streamflow', category: 'streamflow', coverage: 'USA', access: 'api', temporal: '1900-present', resolution: 'Point', description: 'National Water Information System instantaneous and daily mean streamflow at thousands of gauges.', providerName: 'USGS', endpoint: '/api/usgs/iv', params: [{label: 'Site Number', key: 'site', placeholder: 'e.g. 01646500', required: true}, {label: 'Start Date', key: 'start', placeholder: 'YYYY-MM-DD', required: true}, {label: 'End Date', key: 'end', placeholder: 'YYYY-MM-DD', required: true}] },
  { id: 'grdc_daily', name: 'GRDC Daily Discharge', category: 'streamflow', coverage: 'Global', access: 'download', temporal: '1900-present', resolution: 'Point', description: "Global Runoff Data Centre. World's largest repository of river discharge data. Registration required.", providerName: 'BfG', downloadUrl: 'https://www.bafg.de/GRDC/' },
  { id: 'glofas', name: 'GloFAS Reanalysis', category: 'streamflow', coverage: 'Global', access: 'download', temporal: '1979-present', resolution: '0.1 deg', description: 'Global Flood Awareness System river discharge reanalysis. Copernicus Emergency Management Service.', providerName: 'Copernicus', downloadUrl: 'https://cds.climate.copernicus.eu/' },
  { id: 'nwm', name: 'National Water Model', category: 'streamflow', coverage: 'USA', access: 'api', temporal: '2016-present', resolution: 'Reaches', description: 'NOAA NWM streamflow forecasts and retrospective on NHD reaches.', providerName: 'NOAA', endpoint: '/api/nwm/reach', params: [{label: 'Reach ID', key: 'reach_id', placeholder: 'e.g. 123456', required: true}] },
  { id: 'hydrosheds', name: 'HydroSHEDS River Network', category: 'streamflow', coverage: 'Global', access: 'download', temporal: 'Static', resolution: '15 arcsec', description: 'Hydrologically conditioned DEMs and river networks at multiple scales.', providerName: 'WWF', downloadUrl: 'https://www.hydrosheds.org/' },

  // GROUNDWATER
  { id: 'usgs_nwis_gw', name: 'USGS NWIS Groundwater', category: 'groundwater', coverage: 'USA', access: 'api', temporal: '1900-present', resolution: 'Point', description: 'Depth to water table at thousands of observation wells.', providerName: 'USGS', endpoint: '/api/usgs/gw', params: [{label: 'Site Number', key: 'site', placeholder: 'e.g. 391500075500001', required: true}] },
  { id: 'grace_tws', name: 'GRACE-FO TWS Anomalies', category: 'groundwater', coverage: 'Global', access: 'download', temporal: '2002-present', resolution: '0.5 deg', description: 'GRACE Follow-On terrestrial water storage anomalies. Captures groundwater depletion signals.', providerName: 'JPL', downloadUrl: 'https://grace.jpl.nasa.gov/' },
  { id: 'whymap', name: 'WHYMAP GW Resources', category: 'groundwater', coverage: 'Global', access: 'download', temporal: 'Static', resolution: '1:25M', description: 'World-scale groundwater resources map. Hydrogeological units and system boundaries.', providerName: 'BGR/UNESCO', downloadUrl: 'https://www.whymap.org/' },

  // ET & SOIL MOISTURE
  { id: 'gleam', name: 'GLEAM v3.8', category: 'et', coverage: 'Global', access: 'download', temporal: '1980-present', resolution: '0.25 deg', description: 'Global Land Evaporation Amsterdam Model. Actual and potential ET, soil moisture, interception.', providerName: 'GLEAM', downloadUrl: 'https://www.gleam.eu/' },
  { id: 'smap_l4', name: 'SMAP L4 Soil Moisture', category: 'et', coverage: 'Global', access: 'download', temporal: '2015-present', resolution: '9km', description: 'NASA Soil Moisture Active Passive Level 4 surface and root-zone soil moisture.', providerName: 'NSIDC', downloadUrl: 'https://nsidc.org/data/smap' },
  { id: 'mod16', name: 'MOD16 ET (MODIS)', category: 'et', coverage: 'Global', access: 'download', temporal: '2000-present', resolution: '500m', description: 'MODIS-based global terrestrial evapotranspiration using Penman-Monteith.', providerName: 'LP DAAC', downloadUrl: 'https://lpdaac.usgs.gov/products/mod16a2v006/' },
  { id: 'fluxnet', name: 'FLUXNET2015', category: 'et', coverage: 'Global', access: 'download', temporal: 'Varies', resolution: 'Point', description: 'Global network of eddy covariance towers. Energy balance, ET, carbon flux. Gold standard validation.', providerName: 'FLUXNET', downloadUrl: 'https://fluxnet.org/' },
  { id: 'esa_cci_sm', name: 'ESA CCI Soil Moisture', category: 'et', coverage: 'Global', access: 'download', temporal: '1978-present', resolution: '0.25 deg', description: 'European Space Agency Climate Change Initiative combined active+passive microwave soil moisture.', providerName: 'ESA', downloadUrl: 'https://esa-soilmoisture-cci.org/' },

  // CLIMATE & REANALYSIS
  { id: 'era5_land', name: 'ERA5-Land', category: 'climate', coverage: 'Global', access: 'api', temporal: '1950-present', resolution: '0.1 deg', description: 'High-resolution ERA5 land surface reanalysis. Temperature, humidity, snow, runoff, soil layers.', providerName: 'Copernicus', endpoint: '/api/cds/era5-land', params: [{label: 'Year', key: 'year', placeholder: 'YYYY', required: true}, {label: 'Bbox', key: 'bbox', placeholder: 'N,W,S,E', required: true}] },
  { id: 'era5_single', name: 'ERA5 (Single Levels)', category: 'climate', coverage: 'Global', access: 'api', temporal: '1940-present', resolution: '0.25 deg', description: 'Full ERA5 reanalysis: wind, pressure, temperature, radiation, humidity. Requires CDS API key.', providerName: 'Copernicus', endpoint: '/api/cds/era5-single', params: [{label: 'Variable', key: 'variable', placeholder: 'e.g. 2m_temperature', required: true}] },
  { id: 'merra2', name: 'MERRA-2', category: 'climate', coverage: 'Global', access: 'download', temporal: '1980-present', resolution: '0.5 deg', description: 'NASA Modern-Era Retrospective analysis. Comprehensive atmospheric reanalysis with land surface.', providerName: 'NASA GES DISC', downloadUrl: 'https://gmao.gsfc.nasa.gov/reanalysis/MERRA-2/' },
  { id: 'jra55', name: 'JRA-55', category: 'climate', coverage: 'Global', access: 'download', temporal: '1958-present', resolution: '0.5625 deg', description: 'Japan Meteorological Agency 55-year reanalysis. Long record useful for trend analysis.', providerName: 'JMA', downloadUrl: 'https://jra.kishou.go.jp/JRA-55/' },
  { id: 'ncep_ncar', name: 'NCEP/NCAR Reanalysis I', category: 'climate', coverage: 'Global', access: 'download', temporal: '1948-present', resolution: '2.5 deg', description: 'Longest running operational reanalysis. Lower resolution but excellent temporal coverage.', providerName: 'NOAA PSL', downloadUrl: 'https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.html' },

  // REMOTE SENSING
  { id: 'modis_lst', name: 'MODIS Land Surface Temp', category: 'remote', coverage: 'Global', access: 'download', temporal: '2000-present', resolution: '1km', description: 'MOD11A2 8-day LST and emissivity. Used for evapotranspiration and urban heat island studies.', providerName: 'LP DAAC', downloadUrl: 'https://lpdaac.usgs.gov/products/mod11a2v006/' },
  { id: 'modis_ndvi', name: 'MODIS NDVI (MOD13Q1)', category: 'remote', coverage: 'Global', access: 'download', temporal: '2000-present', resolution: '250m', description: '16-day NDVI and EVI composites. Vegetation response to drought and water availability.', providerName: 'LP DAAC', downloadUrl: 'https://lpdaac.usgs.gov/products/mod13q1v006/' },
  { id: 'landsat', name: 'Landsat Collection 2', category: 'remote', coverage: 'Global', access: 'download', temporal: '1972-present', resolution: '30m', description: 'USGS Landsat multispectral imagery. Long-term land cover change, water body delineation.', providerName: 'USGS', downloadUrl: 'https://earthexplorer.usgs.gov/' },
  { id: 'sentinel1', name: 'Sentinel-1 SAR', category: 'remote', coverage: 'Global', access: 'download', temporal: '2014-present', resolution: '10m', description: 'ESA C-band SAR. Flood mapping, soil moisture, snow water equivalent.', providerName: 'ESA', downloadUrl: 'https://scihub.copernicus.eu/' },
  { id: 'srtm', name: 'SRTM DEM', category: 'remote', coverage: 'Global', access: 'download', temporal: 'Static', resolution: '30m', description: 'Shuttle Radar Topography Mission digital elevation model. Basin delineation.', providerName: 'NASA', downloadUrl: 'https://earthexplorer.usgs.gov/' },

  // DROUGHT
  { id: 'usdm', name: 'US Drought Monitor', category: 'drought', coverage: 'USA', access: 'api', temporal: '2000-present', resolution: 'County', description: 'NOAA/NDMC weekly categorical drought classification D0-D4.', providerName: 'NDMC', endpoint: '/api/drought/usdm', params: [{label: 'FIPS or State', key: 'region', placeholder: 'e.g. 06 for CA', required: true}] },
  { id: 'spi_calc', name: 'SPI/SPEI Computed', category: 'drought', coverage: 'Any', access: 'local', temporal: 'Any', resolution: 'Any', description: 'Compute SPI or SPEI from any loaded precipitation dataset using the Analysis Studio.', providerName: 'HydroClaw Built-in' },
  { id: 'pdsi', name: 'PDSI Global', category: 'drought', coverage: 'Global', access: 'download', temporal: '1850-present', resolution: '2.5 deg', description: 'Palmer Drought Severity Index gridded product. Long historical record.', providerName: 'NCAR', downloadUrl: 'https://climatedataguide.ucar.edu/climate-data/palmer-drought-severity-index-pdsi' },
  { id: 'vhi', name: 'VHI (NOAA)', category: 'drought', coverage: 'Global', access: 'download', temporal: '1981-present', resolution: '4km', description: 'Vegetation Health Index from NOAA. Combined TCI+VCI for agricultural drought monitoring.', providerName: 'NOAA STAR', downloadUrl: 'https://www.star.nesdis.noaa.gov/smcd/emb/vci/VH/vh_ftp.php' },

  // LOCAL FILES
  { id: 'nc', name: 'NetCDF / NC4', category: 'local', coverage: 'Local', access: 'local', temporal: 'User-defined', resolution: 'User-defined', description: 'Load local .nc or .nc4 files. Automatically scanned for variables, dimensions, CRS.' },
  { id: 'csv', name: 'CSV Station Data', category: 'local', coverage: 'Local', access: 'local', temporal: 'User-defined', resolution: 'Point', description: 'Comma-separated station observations. Date column auto-detected.' },
  { id: 'zarr', name: 'Zarr Store', category: 'local', coverage: 'Local', access: 'local', temporal: 'User-defined', resolution: 'User-defined', description: 'Cloud-optimized chunked array format. Supports lazy loading of large datasets.' },
  { id: 'geotiff', name: 'GeoTIFF Raster', category: 'local', coverage: 'Local', access: 'local', temporal: 'User-defined', resolution: 'User-defined', description: 'Georeferenced raster. Supports single-band and multi-band GeoTIFF.' },
  { id: 'hdf5', name: 'HDF5 / H5', category: 'local', coverage: 'Local', access: 'local', temporal: 'User-defined', resolution: 'User-defined', description: 'Hierarchical Data Format. Common output from remote sensing and climate models.' },
  { id: 'shapefile', name: 'Shapefile / GeoJSON', category: 'local', coverage: 'Local', access: 'local', temporal: 'Static', resolution: 'Vector', description: 'Vector basin boundaries, gauge locations, administrative regions.' },
];

const DATA_CATEGORIES = [
  { id: 'all', label: 'All Sources' },
  { id: 'precipitation', label: 'Precipitation' },
  { id: 'streamflow', label: 'Streamflow & River' },
  { id: 'groundwater', label: 'Groundwater' },
  { id: 'et', label: 'ET & Soil Moisture' },
  { id: 'climate', label: 'Climate & Reanalysis' },
  { id: 'remote', label: 'Remote Sensing' },
  { id: 'drought', label: 'Drought' },
  { id: 'local', label: 'Local Files' }
];

interface PipelineNode {
  id: string;
  skill: string;
  label: string;
  description: string;
  dependsOn: string[];
  params: Record<string, string>;
  paramsSchema: { required?: string[]; optional?: string[]; defaults?: Record<string, unknown> };
}

interface WorkspaceFile {
  path: string;
  name: string;
}

const SkillsTab: React.FC<{ project: Project; onSwitchTab?: (t: string) => void }> = ({ project, onSwitchTab }) => {
  const [skills, setSkills] = useState<any[]>([]);
  const [swarms, setSwarms] = useState<any[]>([]);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [nodes, setNodes] = useState<PipelineNode[]>([]);
  const [activeSwarmId, setActiveSwarmId] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [objective, setObjective] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const fetchSkills = async () => {
    try {
      const res = await fetch('/api/hydro-fetch/skills', { headers: { 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` } });
      if (res.ok) {
        const data = await res.json();
        setSkills(data.skills || []);
      }
    } catch {}
  };

  const fetchSwarms = async () => {
    try {
      const res = await fetch(`/api/hydro-swarm/sessions?projectPath=${encodeURIComponent(project.path || '')}`, { headers: { 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` } });
      if (res.ok) setSwarms(await res.json());
    } catch {}
  };

  // Lets the param editor below offer "pick a file already in this project"
  // instead of a bare text box for every *_file param — the actual connection
  // between "data pulling/user-provided data" and a skill run.
  const fetchWorkspaceFiles = async () => {
    if (!project.path) return;
    try {
      const res = await fetch(`/api/hydro-data/workspace/scan?projectPath=${encodeURIComponent(project.path)}`, { headers: { 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` } });
      if (!res.ok) return;
      const data = await res.json();
      const files: WorkspaceFile[] = [
        ...(data.inventory?.['Data/raw'] || []),
        ...(data.inventory?.['Data/processed'] || []),
      ].map((f: any) => ({ path: f.path, name: f.name }));
      setWorkspaceFiles(files);
    } catch {}
  };

  useEffect(() => {
    Promise.all([fetchSkills(), fetchSwarms(), fetchWorkspaceFiles()]).finally(() => setLoading(false));
  }, [project.path]);

  const addNode = (skill: any) => {
    const id = `${skill.id}-${Date.now()}`;
    const defaults = skill.params?.defaults || {};
    setNodes(prev => [...prev, {
      id,
      skill: skill.id,
      label: skill.name || skill.id,
      description: skill.description || '',
      dependsOn: [],
      params: { ...defaults },
      paramsSchema: skill.params || {},
    }]);
  };

  const removeNode = (id: string) => {
    setNodes(prev => prev
      .filter(n => n.id !== id)
      .map(n => ({ ...n, dependsOn: n.dependsOn.filter(d => d !== id) }))
    );
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const toggleDep = (nodeId: string, depId: string) => {
    setNodes(prev => prev.map(n => {
      if (n.id !== nodeId) return n;
      const hasDep = n.dependsOn.includes(depId);
      return { ...n, dependsOn: hasDep ? n.dependsOn.filter(d => d !== depId) : [...n.dependsOn, depId] };
    }));
  };

  const updateNodeParam = (nodeId: string, key: string, value: string) => {
    setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n));
  };

  const launchPipeline = async () => {
    if (nodes.length === 0) return;
    setLaunching(true);
    setLaunchError(null);
    try {
      const tasks = nodes.map(n => ({
        id: n.id,
        skill: n.skill,
        dependsOn: n.dependsOn,
        params: n.params,
      }));
      const res = await fetch('/api/hydro-swarm/launch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}`
        },
        body: JSON.stringify({
          objective: objective || `Pipeline: ${nodes.map(n => n.label).join(' -> ')}`,
          tasks,
          projectPath: project.path,
          budget: { maxWorkers: 4, maxWallTimeMin: 60 },
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setActiveSwarmId(data.swarmId);
      fetchSwarms();
    } catch (err: any) {
      setLaunchError(err.message || 'Launch failed');
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', background: '#f8fafc' }}>
      {/* Left: skill catalog */}
      <div style={{ width: 240, borderRight: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', background: '#fff', overflow: 'hidden' }}>
        <div style={{ padding: '16px 16px 8px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>Compute Skills</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>Click to add to pipeline</div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
          {loading && <div style={{ fontSize: 12, color: '#94a3b8', padding: 8 }}>Loading skills...</div>}
          {skills.map((s, i) => (
            <div key={i}
              onClick={() => addNode(s)}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 6, cursor: 'pointer', background: '#f8fafc', transition: 'background 0.15s' }}
              onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
              onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
            >
              <div style={{ fontWeight: 600, fontSize: 12, color: '#1e3a5f' }}>{s.name}</div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 2, lineHeight: 1.4 }}>{s.description?.substring(0, 60)}{s.description?.length > 60 ? '...' : ''}</div>
              <div style={{ marginTop: 4, display: 'inline-block', background: s.runtime === 'python' ? '#dbeafe' : '#dcfce7', color: s.runtime === 'python' ? '#1d4ed8' : '#15803d', fontSize: 10, borderRadius: 4, padding: '1px 6px' }}>{s.runtime}</div>
            </div>
          ))}
          {!loading && skills.length === 0 && <div style={{ fontSize: 12, color: '#94a3b8', padding: 8 }}>No compute skills found.</div>}
        </div>
      </div>

      {/* Center: DAG canvas */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', background: '#fff', display: 'flex', alignItems: 'center', gap: 12 }}>
          <input
            value={objective}
            onChange={e => setObjective(e.target.value)}
            placeholder="Pipeline objective (e.g. Compute SPI for basin, run flood frequency analysis)"
            style={{ flex: 1, border: '1px solid #cbd5e1', borderRadius: 6, padding: '6px 10px', fontSize: 13, color: '#0f172a', outline: 'none' }}
          />
          <button
            onClick={launchPipeline}
            disabled={nodes.length === 0 || launching}
            style={{
              padding: '7px 18px', borderRadius: 6, fontWeight: 600, fontSize: 13,
              background: nodes.length === 0 ? '#e2e8f0' : '#1d4ed8',
              color: nodes.length === 0 ? '#94a3b8' : '#fff',
              border: 'none', cursor: nodes.length === 0 ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            <Play style={{ width: 14, height: 14 }} />
            {launching ? 'Launching...' : 'Launch Pipeline'}
          </button>
        </div>

        {launchError && (
          <div style={{ background: '#fef2f2', borderBottom: '1px solid #fecaca', padding: '8px 16px', fontSize: 12, color: '#dc2626' }}>
            Launch error: {launchError}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', padding: 24, position: 'relative' }}>
          {nodes.length === 0 && (
            <div style={{ textAlign: 'center', paddingTop: 60, color: '#94a3b8' }}>
              <Activity style={{ width: 40, height: 40, margin: '0 auto 12px', opacity: 0.4 }} />
              <div style={{ fontSize: 14, fontWeight: 600 }}>No skills in pipeline yet</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>Click a skill from the left panel to add it</div>
            </div>
          )}

          {/* DAG node list with dependency arrows indicated by node order */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 600, margin: '0 auto' }}>
            {nodes.map((node, i) => (
              <div key={node.id} style={{ position: 'relative' }}>
                {/* Dependency connector line */}
                {node.dependsOn.length > 0 && (
                  <div style={{ position: 'absolute', top: -12, left: 28, width: 2, height: 12, background: '#bfdbfe' }} />
                )}
                <div
                  onClick={() => setSelectedNodeId(selectedNodeId === node.id ? null : node.id)}
                  style={{
                    border: selectedNodeId === node.id ? '2px solid #1d4ed8' : '1px solid #e2e8f0',
                    borderRadius: 10, background: '#fff', padding: '12px 14px',
                    cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 28, height: 28, borderRadius: 7, background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 11, color: '#1d4ed8' }}>
                        {String(i + 1).padStart(2, '0')}
                      </div>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13, color: '#0f172a' }}>{node.label}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{node.description.substring(0, 70)}</div>
                      </div>
                    </div>
                    <button onClick={e => { e.stopPropagation(); removeNode(node.id); }}
                      style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', padding: 4 }}>
                      <X style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                  {node.dependsOn.length > 0 && (
                    <div style={{ marginTop: 8, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10, color: '#64748b' }}>Depends on:</span>
                      {node.dependsOn.map(depId => {
                        const depNode = nodes.find(n => n.id === depId);
                        return depNode ? (
                          <span key={depId} style={{ fontSize: 10, background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0', borderRadius: 4, padding: '1px 6px' }}>
                            {depNode.label}
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}
                  {selectedNodeId === node.id && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #e2e8f0' }} onClick={e => e.stopPropagation()}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 6 }}>Wire dependencies:</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {nodes.filter(n => n.id !== node.id).map(other => (
                          <button key={other.id}
                            onClick={() => toggleDep(node.id, other.id)}
                            style={{
                              fontSize: 11, borderRadius: 5, padding: '3px 10px', cursor: 'pointer',
                              border: node.dependsOn.includes(other.id) ? '1px solid #1d4ed8' : '1px solid #e2e8f0',
                              background: node.dependsOn.includes(other.id) ? '#eff6ff' : '#fff',
                              color: node.dependsOn.includes(other.id) ? '#1d4ed8' : '#374151',
                              fontWeight: node.dependsOn.includes(other.id) ? 600 : 400,
                            }}
                          >
                            {other.label}
                          </button>
                        ))}
                        {nodes.filter(n => n.id !== node.id).length === 0 && (
                          <span style={{ fontSize: 11, color: '#94a3b8' }}>Add more skills to wire dependencies</span>
                        )}
                      </div>

                      {(() => {
                        const required = node.paramsSchema?.required || [];
                        const optional = node.paramsSchema?.optional || [];
                        const allKeys = [...required, ...optional];
                        if (allKeys.length === 0) return null;
                        return (
                          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 6 }}>Parameters:</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {allKeys.map(key => {
                                const isFileParam = /file$/i.test(key);
                                const isRequired = required.includes(key);
                                return (
                                  <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <label style={{ fontSize: 10, color: '#64748b', width: 110, flexShrink: 0 }}>
                                      {key}{isRequired ? ' *' : ''}
                                    </label>
                                    {isFileParam ? (
                                      <select
                                        value={node.params[key] || ''}
                                        onChange={e => updateNodeParam(node.id, key, e.target.value)}
                                        style={{ flex: 1, fontSize: 11, border: '1px solid #cbd5e1', borderRadius: 4, padding: '3px 6px', color: '#0f172a' }}
                                      >
                                        <option value="">— select a file —</option>
                                        {workspaceFiles.map(f => (
                                          <option key={f.path} value={f.path}>{f.path}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        value={node.params[key] || ''}
                                        onChange={e => updateNodeParam(node.id, key, e.target.value)}
                                        placeholder={String(node.paramsSchema?.defaults?.[key] ?? '')}
                                        style={{ flex: 1, fontSize: 11, border: '1px solid #cbd5e1', borderRadius: 4, padding: '3px 6px', color: '#0f172a' }}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Active swarm monitor */}
        {activeSwarmId && (
          <div style={{ borderTop: '1px solid #e2e8f0' }}>
            <SwarmPanel swarmId={activeSwarmId} projectName={project.name} onClose={() => setActiveSwarmId(null)} />
          </div>
        )}
      </div>

      {/* Right: past swarm runs */}
      {swarms.length > 0 && (
        <div style={{ width: 220, borderLeft: '1px solid #e2e8f0', background: '#fff', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '16px 14px 8px', borderBottom: '1px solid #e2e8f0', fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
            Past Runs
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
            {swarms.map((s: any, i: number) => (
              <div key={i}
                onClick={() => setActiveSwarmId(s.swarmId)}
                style={{ padding: '8px 10px', borderRadius: 7, border: '1px solid #e2e8f0', marginBottom: 6, cursor: 'pointer', background: activeSwarmId === s.swarmId ? '#eff6ff' : '#f8fafc' }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, color: '#1e3a5f' }}>{s.objective || s.swarmId?.substring(0, 16)}</div>
                <div style={{ fontSize: 10, color: s.status === 'complete' ? '#15803d' : s.status === 'failed' ? '#dc2626' : '#1d4ed8', marginTop: 2 }}>
                  {s.status} {s.completedTasks != null ? `(${s.completedTasks}/${s.taskCount})` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const DataSourcesTab: React.FC<{ project: Project }> = ({ project }) => {
  const [category, setCategory] = useState('all');
  const [selectedSource, setSelectedSource] = useState<DataSource | null>(null);
  const [fetchStatus, setFetchStatus] = useState<'idle' | 'fetching' | 'done' | 'error'>('idle');
  const [fetchResult, setFetchResult] = useState<{ savedTo?: string; siteName?: string; recordCount?: number; error?: string } | null>(null);
  const [apiParams, setApiParams] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!project.path) return;
    fetch('/api/hydro-data/init-workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` },
      body: JSON.stringify({ projectPath: project.path }),
    }).catch(() => {});
  }, [project.path]);

  const handleFetch = async () => {
    if (!selectedSource || !project.path) return;
    setFetchStatus('fetching');
    setFetchResult(null);

    let endpoint = '';
    let body: Record<string, string> = { projectPath: project.path };

    if (selectedSource.id === 'usgs_nwis_stream') {
      endpoint = '/api/hydro-data/fetch-usgs-streamflow';
      body = { ...body, ...apiParams };
    } else if (selectedSource.id === 'usdm' || selectedSource.id === 'usdm_current' || selectedSource.id === 'spi_calc') {
      endpoint = '/api/hydro-data/fetch-drought-monitor';
      body = { ...body, ...apiParams };
    } else {
      if (selectedSource.downloadUrl) window.open(selectedSource.downloadUrl, '_blank');
      setFetchStatus('idle');
      return;
    }

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('auth-token') || ''}` },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Fetch failed');
      setFetchResult(data);
      setFetchStatus('done');
    } catch (err: any) {
      setFetchResult({ error: err.message });
      setFetchStatus('error');
    }
  };

  const filteredSources = DATA_SOURCES.filter(s => category === 'all' || s.category === category);

  return (
    <div className="flex h-full">
      <div className="w-[220px] bg-background border-r border-border p-4 flex flex-col flex-shrink-0 overflow-y-auto">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Categories</h3>
        <div className="flex flex-col gap-1">
          {DATA_CATEGORIES.map(cat => (
            <button
              key={cat.id}
              onClick={() => setCategory(cat.id)}
              className={`w-full text-sm px-3 py-2 rounded-md text-left transition-colors ${
                category === cat.id
                  ? 'bg-accent text-accent-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 bg-muted/30">
        <div className="mb-5"><RetrievalTools /></div>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Dataset catalog (reference links)</h3>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {filteredSources.map(src => {
            const isSelected = selectedSource?.id === src.id;
            let badgeClass = 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
            if (src.access === 'api') badgeClass = 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
            if (src.access === 'local') badgeClass = 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400';

            return (
              <div
                key={src.id}
                onClick={() => { setSelectedSource(src); setFetchStatus('idle'); setFetchResult(null); setApiParams({}); }}
                className={`rounded-lg border bg-background p-4 cursor-pointer transition-all hover:shadow-md flex flex-col gap-2 ${
                  isSelected ? 'ring-2 ring-primary border-primary' : 'border-border'
                }`}
              >
                <h4 className="text-sm font-semibold text-foreground">{src.name}</h4>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                    {src.coverage}
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${badgeClass}`}>
                    {src.access.toUpperCase()}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground flex justify-between mt-2">
                  <span>{src.temporal}</span>
                  <span>{src.resolution}</span>
                </div>
                <p
                  className="text-xs text-muted-foreground leading-relaxed mt-2"
                  style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                >
                  {src.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {selectedSource && (
        <div className="w-[320px] bg-background border-l border-border p-5 flex flex-col gap-4 overflow-y-auto flex-shrink-0">
          <div className="flex justify-between items-start">
            <h3 className="text-base font-semibold text-foreground pr-4">{selectedSource.name}</h3>
            <button onClick={() => setSelectedSource(null)} className="text-muted-foreground hover:text-foreground">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs px-2 py-1 rounded-md bg-muted text-muted-foreground font-medium">
              Coverage: {selectedSource.coverage}
            </span>
            <span className="text-xs px-2 py-1 rounded-md bg-muted text-muted-foreground font-medium">
              Access: {selectedSource.access.toUpperCase()}
            </span>
          </div>

          <div className="flex flex-col gap-2 border border-border rounded-lg p-3 bg-muted/20">
            <div className="flex justify-between items-center">
              <span className="text-xs text-muted-foreground">Temporal Range</span>
              <span className="text-sm font-medium text-foreground">{selectedSource.temporal}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-muted-foreground">Spatial Res</span>
              <span className="text-sm font-medium text-foreground">{selectedSource.resolution}</span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <h4 className="text-sm font-semibold text-foreground">Description</h4>
            <p className="text-sm text-muted-foreground leading-relaxed">{selectedSource.description}</p>
          </div>

          {selectedSource.providerName && (
            <div className="flex flex-col gap-1.5">
              <h4 className="text-sm font-semibold text-foreground">Data Provider</h4>
              {selectedSource.providerUrl ? (
                <a href={selectedSource.providerUrl} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">
                  {selectedSource.providerName}
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">{selectedSource.providerName}</span>
              )}
            </div>
          )}

          <div className="h-px bg-border w-full my-2"></div>

          <div className="mt-auto">
            {selectedSource.access === 'api' && (
              <div className="flex flex-col gap-3">
                <h4 className="text-sm font-semibold text-foreground mb-1">API Parameters</h4>
                {selectedSource.params?.map((param, i) => (
                  <div key={i} className="flex flex-col gap-1">
                    <label className="text-xs text-muted-foreground">{param.label}</label>
                    <input
                      type="text"
                      placeholder={param.placeholder}
                      value={apiParams[param.key] || ''}
                      onChange={e => setApiParams(prev => ({ ...prev, [param.key]: e.target.value }))}
                      className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                ))}
                <button
                  onClick={handleFetch}
                  disabled={fetchStatus === 'fetching'}
                  className="w-full bg-primary text-primary-foreground rounded-md py-2 text-sm font-medium mt-2 hover:bg-primary/90 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {fetchStatus === 'fetching' ? 'Fetching...' : 'Fetch Data'}
                </button>
                {fetchStatus === 'done' && fetchResult?.savedTo && (
                  <div className="mt-3 rounded-md bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900 p-3 text-xs">
                    <p className="font-semibold text-green-800 dark:text-green-400 mb-1">Saved to project</p>
                    <p className="text-green-700 dark:text-green-500 font-mono">{fetchResult.savedTo}</p>
                    {fetchResult.recordCount && <p className="text-green-600 dark:text-green-600 mt-1">{fetchResult.recordCount} records</p>}
                    <p className="text-green-600 dark:text-green-600 mt-1">View in the Files tab</p>
                  </div>
                )}
                {fetchStatus === 'error' && fetchResult?.error && (
                  <div className="mt-3 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs">
                    <p className="font-semibold text-red-800 dark:text-red-400 mb-1">Fetch failed</p>
                    <p className="text-red-700 dark:text-red-500">{fetchResult.error}</p>
                  </div>
                )}
              </div>
            )}

            {selectedSource.access === 'download' && (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">Download directly from the provider.</p>
                <a
                  href={selectedSource.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full bg-primary text-primary-foreground rounded-md py-2 text-sm font-medium text-center hover:bg-primary/90 transition-colors"
                >
                  Visit Provider
                </a>
              </div>
            )}

            {selectedSource.access === 'local' && (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">Select a local file to add to this project.</p>
                <div className="border-2 border-dashed border-border rounded-lg p-6 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                  <Download className="w-6 h-6 mb-1 text-muted-foreground/60" />
                  <span>Drag &amp; drop files here</span>
                  <span className="text-xs">or click to browse</span>
                </div>
                <button className="w-full bg-primary text-primary-foreground rounded-md py-2 text-sm font-medium hover:bg-primary/90 transition-colors">
                  Add to Project
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const HydroProjectWorkspace: React.FC<HydroProjectWorkspaceProps> = ({ project, onSwitchTab }) => {
  // The study itself lives in the Analysis tab (components/study/StudyView);
  // this workspace is about data, plus a manual skill runner.
  const [activeTab, setActiveTab] = useState<'data' | 'skills'>('data');
  
  return (
    <div className="flex flex-col h-full bg-background">
      {/* Tab bar */}
      <div className="flex border-b border-border bg-background px-4">
        {['data', 'skills'].map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab as any)}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}>
            {tab === 'data' ? 'Data' : 'Advanced: run a single skill'}
          </button>
        ))}
      </div>
      
      {/* Tab content */}
      <div className="flex-1 overflow-hidden">
        {activeTab === 'data' && <DataSourcesTab project={project} />}
        {activeTab === 'skills' && <SkillsTab project={project} onSwitchTab={onSwitchTab} />}
      </div>
    </div>
  );
};

export default HydroProjectWorkspace;
