/**
 * server/utils/questions.js
 * ─────────────────────────
 * A study is the work behind one paper; it can ask several questions. Each
 * question has its own plan, runs and results, and all of them feed the one
 * manuscript.
 *   .hydroclaw/questions.json              { active, questions: [{id, text, kind, places, period, variables, createdAt}] }
 *   .hydroclaw/questions/<id>/plan.json    that question's plan
 * A question uses the study's scope, narrowed to some of its places (domain,
 * gauge or station ids), and optionally its own period and variables. A
 * question of kind 'synthesis' compares the others across all the places.
 *
 * Studies from before questions had one .hydroclaw/plan.json; the first read
 * moves it to question q1, and pipelines and runs without a question id
 * belong to q1.
 */
import { promises as fs } from 'fs';
import path from 'path';

const hc = (projectPath, ...p) => path.join(projectPath, '.hydroclaw', ...p);
export const DEFAULT_QUESTION = 'q1';
const ID = /^q[0-9]{1,3}$/;

export const planFileOf = (qid) => `.hydroclaw/questions/${qid}/plan.json`;
export const questionOfPipeline = (p) => p?.questionId || DEFAULT_QUESTION;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

// Written to a temporary file and renamed into place, so a read that runs at the
// same time (the Study page loads while it marks a question active) sees the old
// or the new list, never an empty file.
async function write(projectPath, data) {
  await fs.mkdir(hc(projectPath), { recursive: true });
  const file = hc(projectPath, 'questions.json');
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2));
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return data;
    } catch (e) {
      // Windows refuses to replace a file that another request has open.
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
    }
  }
}

// One migration per project at a time (the Study page and the agent can read at once).
const migrating = new Map();

async function migrate(projectPath) {
  const legacy = hc(projectPath, 'plan.json');
  const plan = await readJson(legacy, null);
  if (!plan) return { active: null, questions: [] };
  const brief = await readJson(path.join(projectPath, 'workflow_brief.json'), {});
  const q = {
    id: DEFAULT_QUESTION,
    text: plan.recipe?.question || brief.description || plan.title || 'Question 1',
    places: null, period: null, variables: null,
    createdAt: plan.createdAt || new Date().toISOString(),
  };
  await fs.mkdir(hc(projectPath, 'questions', q.id), { recursive: true });
  await fs.writeFile(hc(projectPath, 'questions', q.id, 'plan.json'), JSON.stringify({ ...plan, question: { id: q.id, text: q.text } }, null, 2));
  await fs.rename(legacy, hc(projectPath, 'plan.legacy.json')).catch(() => {});
  return write(projectPath, { active: q.id, questions: [q] });
}

/** { active, questions } for a study; [] questions before any plan or question exists. */
export async function readQuestions(projectPath) {
  const data = await readJson(hc(projectPath, 'questions.json'), null);
  if (data) return { active: data.active || data.questions?.[0]?.id || null, questions: data.questions || [] };
  if (!migrating.has(projectPath)) {
    migrating.set(projectPath, migrate(projectPath).finally(() => migrating.delete(projectPath)));
  }
  return migrating.get(projectPath);
}

function clean(patch) {
  const out = {};
  if (patch.text !== undefined) {
    const text = String(patch.text || '').trim();
    if (!text) throw new Error('A question needs its text');
    out.text = text.slice(0, 600);
  }
  if (patch.places !== undefined) out.places = Array.isArray(patch.places) && patch.places.length ? patch.places.map(String) : null;
  if (patch.period !== undefined) out.period = patch.period && (patch.period.start || patch.period.end) ? { start: patch.period.start || null, end: patch.period.end || null } : null;
  if (patch.kind !== undefined) out.kind = patch.kind === 'synthesis' ? 'synthesis' : 'question';
  if (patch.variables !== undefined) out.variables = Array.isArray(patch.variables) && patch.variables.length ? patch.variables.map((v) => (typeof v === 'string' ? v : v.id)) : null;
  return out;
}

export async function addQuestion(projectPath, patch) {
  const data = await readQuestions(projectPath);
  // The first plan of a study without questions creates q1 from the recipe's
  // generic question (auto); the first question added while it has not run
  // takes its place instead of sitting beside it as a duplicate.
  const auto = !patch.auto && patch.kind !== 'synthesis' && data.questions.find((q) => q.auto);
  if (auto && !(await readJson(hc(projectPath, 'questions', auto.id, 'plan.json'), {}))?.runs?.length) {
    Object.assign(auto, clean({ ...patch, text: patch.text ?? auto.text }));
    delete auto.auto;
    if (patch.active !== false) data.active = auto.id;
    await write(projectPath, data);
    return auto;
  }
  const n = Math.max(0, ...data.questions.map((q) => Number(q.id.slice(1)) || 0)) + 1;
  const q = { id: `q${n}`, places: null, period: null, variables: null, ...clean({ ...patch, text: patch.text ?? '' }), ...(patch.auto ? { auto: true } : {}), createdAt: new Date().toISOString() };
  data.questions.push(q);
  if (patch.active !== false || !data.active) data.active = q.id;
  await write(projectPath, data);
  return q;
}

export async function updateQuestion(projectPath, id, patch) {
  const data = await readQuestions(projectPath);
  const q = data.questions.find((x) => x.id === id);
  if (!q) throw new Error(`No question '${id}' in this study`);
  Object.assign(q, clean(patch));
  if (patch.active) data.active = id;
  await write(projectPath, data);
  return q;
}

/**
 * The question a call is about: the id given, else the active one. With
 * `create`, a study without questions gets q1 (its text from `text`).
 */
export async function resolveQuestion(projectPath, id, { create = false, text } = {}) {
  const data = await readQuestions(projectPath);
  if (id) {
    if (!ID.test(id)) throw new Error(`question must be an id like q1, q2; got '${id}'`);
    const q = data.questions.find((x) => x.id === id);
    if (!q) throw new Error(`No question '${id}' in this study; add it first (set_question)`);
    return q;
  }
  const q = data.questions.find((x) => x.id === data.active) || data.questions[0];
  if (q || !create) return q || null;
  return addQuestion(projectPath, { text: text || 'Question 1', auto: true });
}

/**
 * The study scope narrowed to one question: its places (domain, gauge or
 * station ids), period and variables when it sets them.
 */
export function narrowScope(scope, q) {
  if (!q) return scope;
  const out = { ...scope };
  const places = q.places?.length ? new Set(q.places.map(String)) : null;
  if (places) {
    out.domains = scope.domains.filter((d) => places.has(String(d.id)));
    if (scope.sites) {
      const sites = scope.sites.filter((s) => places.has(String(s)));
      out.sites = sites.length ? sites : out.domains.length ? scope.sites : null;
      if (sites.length && !sites.includes(scope.site)) out.site = sites[0];
    }
    if (scope.stations) {
      const stations = scope.stations.filter((s) => places.has(String(s)));
      out.stations = stations.length ? stations : scope.stations;
    }
  }
  if (q.period?.start || q.period?.end) out.period = { start: q.period.start || scope.period.start, end: q.period.end || scope.period.end };
  if (q.variables?.length) {
    const want = new Set(q.variables);
    const kept = scope.variables.filter((v) => want.has(v.id));
    out.variables = kept.length ? kept : q.variables.map((id) => ({ id }));
  }
  return out;
}

/**
 * Results of a question's completed steps, newest run winning, for plans of
 * other questions that use them: {questions.<qid>.steps.<step>.<field>}.
 */
export async function questionResults(projectPath, qid) {
  const dir = hc(projectPath, 'pipelines');
  const files = (await fs.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'));
  const pipes = [];
  for (const f of files) {
    const p = await readJson(path.join(dir, f), null);
    if (p && questionOfPipeline(p) === qid) pipes.push(p);
  }
  pipes.sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  const out = {};
  for (const p of pipes) for (const t of p.tasks || []) if (t.status === 'complete' && t.output) out[t.id] = t.output;
  return out;
}

const QREF = /\{questions\.(q[0-9]{1,3})\.steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}/g;
// {questions.*.steps.<step>.<field>}: that result from every question about places.
const QALL = /\{questions\.\*\.steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}/g;

/** The study's questions about places (not the synthesis), in order. */
export async function placeQuestions(projectPath) {
  return (await readQuestions(projectPath)).questions.filter((q) => q.kind !== 'synthesis');
}

const lookup = (obj, dotted) => dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * Bind {questions.<qid>.steps.<step>.<field>} to another question's results.
 * {questions.*.steps.<step>.<field>} becomes [{question, places, value}] over
 * the questions about places.
 * Returns { value, waiting: [qid…], uses: [qid…] }: the questions whose results
 * are missing, and all the questions it reads.
 */
export async function bindQuestionRefs(value, projectPath, self) {
  const wanted = new Set();
  const text = JSON.stringify(value ?? null);
  text.replace(QREF, (m, q) => { wanted.add(q); return m; });
  const all = QALL.test(text) ? (await placeQuestions(projectPath)).filter((q) => q.id !== self) : [];
  QALL.lastIndex = 0;
  all.forEach((q) => wanted.add(q.id));
  if (!wanted.size) return { value, waiting: [], uses: [] };
  if (wanted.has(self)) throw new Error(`A question cannot use its own results through {questions.${self}…}; use {steps.<id>.<field>}`);
  const results = {};
  for (const q of wanted) results[q] = await questionResults(projectPath, q);
  const waiting = new Set();
  const across = (step, field) => all.map((q) => {
    const got = lookup(results[q.id][step], field);
    if (got === undefined) waiting.add(q.id);
    return { question: q.id, places: q.places || null, value: got ?? null };
  });
  const bind = (v) => {
    if (typeof v === 'string') {
      const every = v.match(/^\{questions\.\*\.steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}$/);
      if (every) return across(every[1], every[2]);
      v = v.replace(QALL, (m, step, field) => JSON.stringify(across(step, field)));
      const whole = v.match(/^\{questions\.(q[0-9]{1,3})\.steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_.[\]-]+)\}$/);
      if (whole) {
        const got = lookup(results[whole[1]][whole[2]], whole[3]);
        if (got === undefined) { waiting.add(whole[1]); return v; }
        return got;
      }
      return v.replace(QREF, (m, q, step, field) => {
        const got = lookup(results[q][step], field);
        if (got === undefined) { waiting.add(q); return m; }
        return typeof got === 'object' ? JSON.stringify(got) : String(got);
      });
    }
    if (Array.isArray(v)) return v.map(bind);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x)]));
    return v;
  };
  return { value: bind(value), waiting: [...waiting], uses: [...wanted] };
}
