/**
 * server/utils/scope.js
 * ─────────────────────
 * The project's study scope in workflow_brief.json → `scope`:
 *   { studyArea: { type: gage|point|bbox|basin, name, site, lat, lon, bbox:{west,south,east,north}, areaKm2 },
 *     period: { start, end }, variables: [], confirmed, confirmedAt, updatedAt }
 * Updates merge into the existing brief (never replacing the workflow
 * fields), and the legacy `spatial`/`scopeConfirmed` fields are kept in sync
 * for older readers. A USGS gage number is resolved to its name,
 * coordinates and drainage area so every later step can use them.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { listRecipes } from './planner.js';

const USGS_SITE_URL = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/monitoring-locations/items/';
const briefPath = (projectPath) => path.join(projectPath, 'workflow_brief.json');

export async function readBrief(projectPath) {
  try {
    return JSON.parse(await fs.readFile(briefPath(projectPath), 'utf8'));
  } catch {
    return {};
  }
}

async function writeBrief(projectPath, brief) {
  const file = briefPath(projectPath);
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(brief, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

export async function resolveGage(site) {
  const id = String(site).trim().toUpperCase().replace(/^USGS-/, '');
  if (!/^\d{8,15}$/.test(id)) throw new Error(`'${site}' is not a USGS site number`);
  const res = await fetch(`${USGS_SITE_URL}USGS-${id}?f=json`, { headers: { 'User-Agent': 'HydroClaw/1.0' } });
  if (res.status === 404) throw new Error(`USGS site ${id} not found`);
  if (!res.ok) throw new Error(`USGS site lookup failed: HTTP ${res.status}`);
  const f = await res.json();
  const p = f.properties || {};
  const [lon, lat] = f.geometry?.coordinates || [];
  const mi2 = p.contributing_drainage_area || p.drainage_area;
  return {
    site: id,
    name: p.monitoring_location_name || null,
    lat: lat ?? null,
    lon: lon ?? null,
    areaKm2: mi2 ? Math.round(mi2 * 2.589988110336 * 10) / 10 : null,
    state: p.state_name || null,
    huc: p.hydrologic_unit_code || null,
  };
}

function validDate(d) {
  return d == null || d === '' || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
}

// Study-spec lists are merged by id, so the agent or UI can add one dataset or
// domain at a time; an entry with `remove: true` deletes that id.
function mergeById(prev = [], patch) {
  if (!Array.isArray(patch)) return prev;
  const out = new Map(prev.map((x) => [x.id, x]));
  for (const item of patch) {
    if (!item?.id) throw new Error('every dataset/domain/variable entry needs an id');
    if (item.remove) out.delete(item.id);
    else out.set(item.id, { ...(out.get(item.id) || {}), ...item });
  }
  return [...out.values()];
}

const ROLES = ['reference', 'evaluated', 'observation', 'input'];
const STRATA = ['season', 'month', 'year', 'decade', 'water_year'];

function checkSpec({ datasets, domains, strata }) {
  for (const d of datasets) {
    if (d.role && !ROLES.includes(d.role)) throw new Error(`dataset '${d.id}': role must be one of ${ROLES.join(', ')}`);
  }
  const ids = new Set(domains.map((d) => d.id));
  for (const d of domains) {
    if (d.parent && !ids.has(d.parent)) throw new Error(`domain '${d.id}': parent '${d.parent}' is not a domain`);
    if (d.bbox) {
      const { west, south, east, north } = d.bbox;
      if ([west, south, east, north].some((v) => typeof v !== 'number') || west >= east || south >= north) {
        throw new Error(`domain '${d.id}': bbox must be {west, south, east, north} with west < east and south < north`);
      }
    }
  }
  const bad = strata.filter((x) => !STRATA.includes(x));
  if (bad.length) throw new Error(`strata must be from ${STRATA.join(', ')}; got ${bad.join(', ')}`);
}

/**
 * Merge a scope update.
 * `patch` = { studyArea?, period?, confirm?,
 *   datasets?: [{id, role, source: 'catalog'|'registered', registered?: <dataset id>, label?}],
 *   domains?:  [{id, name?, type: 'bbox'|'huc'|'gage'|'point'|'polygon', bbox?, huc?, site?, lat?, lon?, geometryFile?, parent?}],
 *   variables?: [{id, units?, label?}] (or plain strings), strata?: ['season', 'decade', ...],
 *   units?: 'si' | 'us' | null (null: by location, see layout.js studyUnits) }.
 * Returns { scope, resolved } where resolved describes any gage lookup.
 */
export async function updateScope(projectPath, patch = {}) {
  const brief = await readBrief(projectPath);
  const prev = brief.scope || {};
  const area = { ...(prev.studyArea || {}), ...(patch.studyArea || {}) };
  const period = { ...(prev.period || {}), ...(patch.period || {}) };
  if (!validDate(period.start) || !validDate(period.end)) throw new Error('period dates must be YYYY-MM-DD');
  if (period.start && period.end && period.start > period.end) throw new Error('period.start is after period.end');
  if (area.bbox) {
    const { west, south, east, north } = area.bbox;
    if ([west, south, east, north].some((v) => typeof v !== 'number') || west >= east || south >= north) {
      throw new Error('bbox must be {west, south, east, north} in degrees with west < east and south < north');
    }
  }

  let resolved = null;
  if (area.site && (patch.studyArea?.site || area.lat == null)) {
    resolved = await resolveGage(area.site);
    area.type ||= 'gage';
    area.site = resolved.site;
    area.name ||= resolved.name;
    area.lat = resolved.lat;
    area.lon = resolved.lon;
    area.areaKm2 ??= resolved.areaKm2;
    area.huc ??= resolved.huc;
    area.state ??= resolved.state;
  }
  if (!area.type) area.type = area.bbox ? 'bbox' : area.lat != null ? 'point' : null;

  const asVar = (v) => (typeof v === 'string' ? { id: v } : v);
  const datasets = mergeById(prev.datasets, patch.datasets);
  const domains = mergeById(prev.domains, patch.domains);
  const variables = mergeById((prev.variables || []).map(asVar), patch.variables?.map(asVar));
  const strata = patch.strata || prev.strata || [];
  checkSpec({ datasets, domains, strata });
  if (patch.units !== undefined && ![null, 'si', 'us'].includes(patch.units)) throw new Error("units must be 'si', 'us' or null (by location)");
  const units = patch.units !== undefined ? patch.units : prev.units ?? null;

  const scope = {
    ...prev,
    studyArea: area,
    period,
    datasets,
    domains,
    variables,
    strata,
    units,
    updatedAt: new Date().toISOString(),
  };
  if (patch.confirm === true) { scope.confirmed = true; scope.confirmedAt = scope.updatedAt; }
  if (patch.confirm === false) scope.confirmed = false;

  brief.scope = scope;
  // Legacy fields read by older templates and the MCP bbox gate.
  brief.scopeConfirmed = !!scope.confirmed;
  if (area.bbox) {
    brief.spatial = { lat_min: area.bbox.south, lat_max: area.bbox.north, lon_min: area.bbox.west, lon_max: area.bbox.east, crs: 'EPSG:4326' };
  }
  await writeBrief(projectPath, brief);
  return { scope, resolved };
}

/** Merge workflow-card fields into the brief without touching an existing scope. */
export async function mergeWorkflowIntoBrief(projectPath, workflow) {
  const brief = await readBrief(projectPath);
  // Each recipe lists the dashboard workflows it serves (compute/recipes/*.json).
  const recipe = workflow.recipe || (await listRecipes()).find((r) => (r.workflows || []).includes(workflow.id))?.id || null;
  const sameWorkflow = brief.workflowId === workflow.id;
  const next = {
    ...brief,
    workflowId: workflow.id,
    title: workflow.title || '',
    description: workflow.description || '',
    recipe: recipe || brief.recipe || null,
    skills: Array.isArray(workflow.skills) ? workflow.skills : [],
    datasets: Array.isArray(workflow.datasets) ? workflow.datasets : [],
    outputs: Array.isArray(workflow.outputs) ? workflow.outputs : [],
    launchedAt: new Date().toISOString(),
    spatial: brief.spatial ?? null,
    datasetsStatus: sameWorkflow && Array.isArray(brief.datasetsStatus) ? brief.datasetsStatus
      : (workflow.datasets || []).map((name) => ({ name, status: 'unknown', location: null })),
    scopeConfirmed: !!brief.scopeConfirmed,
  };
  await writeBrief(projectPath, next);
  return next;
}
