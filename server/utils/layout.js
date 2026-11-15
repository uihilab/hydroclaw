/**
 * Where a study's files live, one folder per dataset and per question, and
 * how they connect:
 *
 *   Data/<dataset>/            one data request: source, place, product, period
 *     dataset.json             the request, its versions (file checksums, when it
 *                              was retrieved, with which tool and package versions)
 *                              and the question steps that use it
 *     versions/v<N>/           an earlier version, kept when a re-fetch returns
 *                              different data
 *   Analysis/<question>/       one question
 *     question.json            its text, its own scope (places, period, variables,
 *                              units), the datasets it reads and each step's
 *                              inputs and output folder
 *     README.md                the same, for people
 *     <step>/                  that step's outputs
 *
 * Two questions asking for the same data share its folder, so it is fetched
 * once; a re-plan that moves a step's folder reuses its results (hydro-swarm
 * cache) instead of computing or downloading them again.
 */
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';

const KEY_FIELDS = ['station', 'stations', 'site', 'sites', 'huc', 'product', 'variable', 'variables', 'dataset', 'collection', 'start', 'end'];
const NOT_REQUEST = new Set(['output_dir', 'check_only', 'script', 'script_file', 'packages', 'imports', 'name', 'method_id']);

const slug = (v) => String(Array.isArray(v) ? v.join('-') : v).toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** What a fetch step asks for: a package step's inputs, a skill's params, without file and tool settings. */
export function requestOf(params, kind) {
  const src = kind === 'package' ? params?.inputs || {} : params || {};
  return Object.fromEntries(Object.entries(src).filter(([k, v]) => !NOT_REQUEST.has(k) && v != null && v !== '').sort(([a], [b]) => a.localeCompare(b)));
}

/** A readable, stable id for a data request, e.g. coops_8771450_hourly-height_1990-01-01_2023-12-31_3f9a1c. */
export function datasetId(capability, request) {
  const source = capability.replace(/^fetch\./, '').replace(/\./g, '-');
  const keys = KEY_FIELDS.filter((k) => request[k] != null).map((k) => slug(request[k]));
  const rest = Object.entries(request).filter(([k]) => !KEY_FIELDS.includes(k));
  const hash = rest.length ? crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 6) : '';
  return [source, ...keys, hash].filter(Boolean).join('_');
}

/** Whether a step's tool takes an output folder (package runners always do). */
export function takesOutputDir(chosen, runner) {
  if (chosen?.kind === 'package') return true;
  const p = runner?.params || {};
  return [...(p.required || []), ...(p.optional || [])].includes('output_dir') || p.defaults?.output_dir != null;
}

/** The folder a plan step writes to: its dataset's for a fetch, its question's otherwise. */
export function stepFolder({ capability, chosen, params, qid, stepId }) {
  if (capability.startsWith('fetch.')) {
    const request = requestOf(params, chosen?.kind);
    const id = datasetId(capability, request);
    return { dir: `Data/${id}`, dataset: { id, capability, request, method: chosen?.methodId || chosen?.skill || null } };
  }
  return { dir: `Analysis/${qid}/${stepId}`, dataset: null };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

/**
 * Write a question's folder (question.json, README.md) from its plan, and
 * note in each dataset's dataset.json which steps of the question use it.
 */
export async function writeQuestionFolder(projectPath, plan) {
  const qid = plan.question?.id;
  if (!projectPath || !qid) return;
  const dir = path.join(projectPath, 'Analysis', qid);
  await fs.mkdir(dir, { recursive: true });
  const active = plan.steps.filter((s) => s.status !== 'skipped');
  const byId = Object.fromEntries(active.map((s) => [s.id, s]));
  const datasets = active.filter((s) => s.dataset).map((s) => ({ id: s.dataset.id, folder: s.params?.output_dir, step: s.id, source: s.capability, request: s.dataset.request }));
  const steps = active.map((s) => {
    const from = (s.dependsOn || []).map((d) => byId[d]).filter(Boolean);
    return {
      id: s.id, what: s.purpose || s.label, method: s.chosen?.methodId || s.chosen?.skill || null, status: s.status,
      reads: { datasets: from.filter((d) => d.dataset).map((d) => d.dataset.id), steps: from.filter((d) => !d.dataset).map((d) => d.id), questions: s.usesQuestions || [] },
      folder: s.params?.output_dir || null,
    };
  });
  const scope = plan.scope || {};
  const doc = {
    id: qid, text: plan.question.text, kind: plan.question.kind || 'question', recipe: plan.recipe?.id || null, plan: `.hydroclaw/questions/${qid}/plan.json`,
    scope: { places: { sites: scope.sites || [], stations: scope.stations || [], domains: (scope.domains || []).map((d) => d.id) }, period: scope.period, variables: scope.variables, units: scope.units },
    datasets, steps, updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(path.join(dir, 'question.json'), `${JSON.stringify(doc, null, 2)}\n`);

  const places = [...doc.scope.places.stations, ...doc.scope.places.sites, ...doc.scope.places.domains];
  const md = [
    `# ${qid.toUpperCase()}: ${plan.question.text || ''}`, '',
    `Places: ${places.join(', ') || 'the study area'}. Period: ${scope.period?.start || '?'} to ${scope.period?.end || '?'}. Units: ${scope.units === 'us' ? 'US customary' : 'SI'}.`, '',
    '## Data', '',
    ...(datasets.length ? datasets.map((d) => `- \`${d.folder}\` (${d.source}), read by step ${d.step}`) : ['- none of its own']), '',
    '## Steps', '',
    '| Step | What | Reads | Writes |', '|---|---|---|---|',
    ...steps.map((s) => `| ${s.id} | ${s.what} | ${[...s.reads.datasets.map((d) => `data ${d}`), ...s.reads.steps, ...s.reads.questions.map((q) => `question ${q}`)].join(', ') || '—'} | ${s.folder ? `\`${s.folder}\`` : '—'} |`),
    '',
  ];
  await fs.writeFile(path.join(dir, 'README.md'), md.join('\n'));

  for (const d of datasets) {
    if (!d.folder) continue;
    const file = path.join(projectPath, d.folder, 'dataset.json');
    const cur = await readJson(file, null) || { id: d.id, source: d.source, request: d.request, versions: [], usedBy: [] };
    cur.usedBy = [...(cur.usedBy || []).filter((u) => u.question !== qid), { question: qid, step: d.step }]
      .sort((a, b) => a.question.localeCompare(b.question));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `${JSON.stringify(cur, null, 2)}\n`);
  }
}

async function sha256(file) {
  return crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
}

async function filesIn(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.isFile() && e.name !== 'dataset.json') out.push(e.name);
  }
  return out.sort();
}

/** Before a dataset is fetched again: copy its current files aside, so a changed result can become a new version. */
export async function snapshotDataset(projectPath, folder) {
  const dir = path.join(projectPath, folder);
  const names = await filesIn(dir);
  if (!names.length) return null;
  const tmp = path.join(dir, 'versions', '.previous');
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp, { recursive: true });
  for (const n of names) await fs.copyFile(path.join(dir, n), path.join(tmp, n));
  return tmp;
}

/**
 * After a fetch (or a cache hit that placed its files): record the folder's
 * files as the current version when they differ from the last one; the
 * previous files, if snapshotted, are kept under versions/v<N>/.
 */
export async function recordDatasetVersion(projectPath, folder, { result, provenanceFile, retrievedAt, snapshot } = {}) {
  const dir = path.join(projectPath, folder);
  const file = path.join(dir, 'dataset.json');
  const doc = await readJson(file, null) || { id: path.basename(folder), versions: [], usedBy: [] };
  const files = {};
  for (const n of await filesIn(dir)) {
    const st = await fs.stat(path.join(dir, n));
    files[n] = { sha256: await sha256(path.join(dir, n)), bytes: st.size };
  }
  const last = doc.versions?.[doc.versions.length - 1];
  const same = last && JSON.stringify(Object.entries(last.files || {}).map(([n, f]) => [n, f.sha256])) === JSON.stringify(Object.entries(files).map(([n, f]) => [n, f.sha256]));
  if (!same && Object.keys(files).length) {
    const version = `v${(doc.versions?.length || 0) + 1}`;
    if (last && snapshot) await fs.rename(snapshot, path.join(dir, 'versions', last.version)).catch(() => {});
    const r = result || {};
    doc.versions = [...(doc.versions || []), {
      version, retrievedAt: retrievedAt || new Date().toISOString(), files,
      records: r.n_records ?? r.n_valid ?? r.n_days ?? r.n ?? null,
      period: r.start || r.start_date ? { start: r.start || r.start_date, end: r.end || r.end_date } : null,
      tool: { method: r.method_id || null, packages: r.packages || null, script_sha256: r.script_sha256 || null }, provenance: provenanceFile || null,
    }];
    doc.current = version;
  }
  // Files present again (fetched after a removal): the dataset is no longer marked removed.
  if (Object.keys(files).length) delete doc.files_removed_at;
  if (snapshot) await fs.rm(snapshot, { recursive: true, force: true }).catch(() => {});
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

// Contiguous US, Alaska, Hawaii, Puerto Rico.
const US_BOXES = [[-125, -66, 24.5, 49.5], [-170, -129, 51, 72], [-161, -154, 18.5, 22.5], [-68, -65, 17.8, 18.6]];

/** The units a study reports in: the user's choice, else US customary for places in the United States, SI elsewhere. */
export function studyUnits(scopeOrBrief) {
  const s = scopeOrBrief?.scope || scopeOrBrief || {};
  if (s.units === 'si' || s.units === 'us') return s.units;
  const a = s.studyArea || s;
  // USGS gages, NOAA tide stations (7 digits), HUCs and states are all in the US.
  if ((a.sites || []).length || a.site || (a.stations || []).some((x) => /^\d{7}$/.test(String(x))) || a.huc || a.state) return 'us';
  const lat = a.lat ?? (a.bbox ? (a.bbox.south + a.bbox.north) / 2 : null);
  const lon = a.lon ?? (a.bbox ? (a.bbox.west + a.bbox.east) / 2 : null);
  if (lat != null && lon != null && US_BOXES.some(([w, e, so, n]) => lon >= w && lon <= e && lat >= so && lat <= n)) return 'us';
  return 'si';
}
