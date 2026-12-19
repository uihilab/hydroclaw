/**
 * The manuscript as sections, figures and review notes, for writing it with
 * the user one section at a time (Study → Manuscript).
 *
 *   Reporting/paper/manuscript.qmd   sections by "## " heading; the narrative
 *                                    ones are slots (<!-- SLOT:name -->) that
 *                                    re-assembly keeps, the rest are rebuilt
 *                                    from the run records
 *   Reporting/paper/notes.json       the user's notes on sections and figures,
 *                                    and the agent's replies
 *   Reporting/paper/facts.json       what the run records say (assembler); the
 *                                    numbers of each section are checked against it
 *   Reporting/paper/sections.json    the author's approval of each section, valid
 *                                    while its text is unchanged
 *   Reporting/paper/written.json     the facts each section was written against
 *                                    (facts.json stamp); a section is stale once
 *                                    the facts change under it (re-assembly after
 *                                    new results), until it is saved or approved again
 *
 * Study area and data, methods and results are drafted by the agent; the
 * abstract, introduction, discussion and conclusions are the author's.
 */
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { styleIssues } from './manuscriptStyle.js';

const PAPER = path.join('Reporting', 'paper');
const qmdPath = (projectPath) => path.join(projectPath, PAPER, 'manuscript.qmd');
const notesPath = (projectPath) => path.join(projectPath, PAPER, 'notes.json');
const factsPath = (projectPath) => path.join(projectPath, PAPER, 'facts.json');
const approvalsPath = (projectPath) => path.join(projectPath, PAPER, 'sections.json');
const writtenPath = (projectPath) => path.join(projectPath, PAPER, 'written.json');
const AGENT_SECTIONS = new Set(['data', 'methods', 'results']);
const hashOf = (text) => crypto.createHash('sha256').update(String(text || '').trim()).digest('hex').slice(0, 16);

async function readJsonFile(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

/** Mark a section as written (or read and approved) against the facts as they are now. */
async function stampSection(projectPath, id) {
  const facts = await readJsonFile(factsPath(projectPath), null);
  if (!facts?.stamp) return;
  const written = await readJsonFile(writtenPath(projectPath), {});
  written.sections = { ...(written.sections || {}), [id]: facts.stamp };
  await fs.writeFile(writtenPath(projectPath), `${JSON.stringify(written, null, 1)}\n`, 'utf8');
}

// A recorded value as it may appear in the text: itself, in the other unit
// system (m/ft, m³/s/ft³/s, km²/mi², mm/in) or as a percentage.
const FACTORS = [1, 3.280839895, 1 / 3.280839895, 35.31466672, 1 / 35.31466672, 0.386102159, 1 / 0.386102159, 25.4, 1 / 25.4, 100];

function collectNumbers(v, out) {
  if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => collectNumbers(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectNumbers(x, out));
  else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) out.push(Number(v));
  return out;
}

/**
 * Numbers in a section's text that no recorded value explains (after unit
 * conversion and rounding to the written precision). Years, small counts,
 * citations, cross-references and figure paths are skipped.
 */
export function uncheckedNumbers(text, facts) {
  if (!facts) return null;
  const tableNumbers = (ts) => ts?.map((t) => t.markdown.match(/-?\d[\d,]*\.?\d*/g)?.map((x) => x.replace(/,/g, '')));
  const known = collectNumbers([facts.steps?.map((s) => [s.numbers, tableNumbers(s.tables), tableNumbers(s.supplement_tables)]), facts.datasets, facts.places, facts.period], []);
  const candidates = known.flatMap((v) => FACTORS.map((k) => v * k));
  const body = String(text || '')
    .replace(/\[[^\]]*@[^\]]*\]/g, ' ')      // [@key; @key]
    .replace(/@[A-Za-z0-9_:-]+/g, ' ')         // @key, @fig-x
    .replace(/\]\([^)]*\)(\{[^}]*\})?/g, ']') // figure paths and ids
    .replace(/\{#[^}]*\}/g, ' ')
    // dates written out: 13 September 2008, September 13, 2008-09-13
    .replace(/\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?/gi, ' ')
    .replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b/gi, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  const out = [];
  for (const m of body.matchAll(/(?<![\w.])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.])-?\d+(?:\.\d+)?/g)) {
    const raw = m[0];
    const x = Number(raw.replace(/,/g, ''));
    const decimals = (raw.split('.')[1] || '').length;
    if (!decimals && (Math.abs(x) < 10 || (x >= 1800 && x <= 2100))) continue;
    const tol = decimals ? 0.5 * 10 ** -decimals + 1e-9 : Math.max(0.5, 0.005 * Math.abs(x));
    if (!candidates.some((c) => Math.abs(c - x) <= tol)) out.push(raw);
  }
  return [...new Set(out)];
}
const SLOT = /<!-- SLOT:(\w+) -->\n?([\s\S]*?)\n?<!-- \/SLOT:\1 -->/;

/** Words of a section's prose: figures, tables, captions and citations are not counted. */
export function wordCount(text) {
  const body = String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, ' ')
    .split('\n').filter((l) => !/^\s*(\||: )/.test(l)).join('\n')
    .replace(/\[[^\]]*@[^\]]*\]/g, ' ');
  return (body.match(/[A-Za-z0-9][\w'’.-]*/g) || []).length;
}

const slug = (s) => s.toLowerCase().replace(/\{[^}]*\}/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Sections and figures of the manuscript, with the file's modification time for polling. */
export async function readManuscript(projectPath) {
  const file = qmdPath(projectPath);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return { exists: false };
  const text = (await fs.readFile(file, 'utf8')).replace(/\r\n/g, '\n');
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const sections = [];
  const facts = await readJsonFile(factsPath(projectPath), null);
  const approvals = await readJsonFile(approvalsPath(projectPath), {});
  const marks = (await readJsonFile(writtenPath(projectPath), {})).sections || {};
  const parts = body.split(/^## /m).slice(1);
  // Written slot text by id, for the style check's repetition test across sections.
  const written = Object.fromEntries(parts.map((part) => part.match(SLOT)).filter(Boolean)
    .map((m) => [m[1], m[2].trim().startsWith('*[') ? '' : m[2].trim()]));
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const heading = part.slice(0, nl).trim();
    const content = part.slice(nl + 1).trim();
    const slot = content.match(SLOT);
    const slotText = slot ? slot[2].trim() : null;
    const own = slot && !slotText.startsWith('*[') ? slotText : '';
    sections.push({
      owner: slot ? (AGENT_SECTIONS.has(slot[1]) ? 'agent' : 'author') : 'records',
      approved: !!own && approvals[slot[1]]?.hash === hashOf(own),
      // Written against facts that have changed since (new results, a different readiness level).
      stale: !!own && !!facts?.stamp && !!marks[slot[1]] && marks[slot[1]] !== facts.stamp,
      // Numbers no run record explains (agent-drafted sections), null without facts.
      unchecked: own && AGENT_SECTIONS.has(slot[1]) ? uncheckedNumbers(own, facts) : [],
      // House-style issues (manuscriptStyle.js): the agent fixes them before the author reads the section.
      style: own ? styleIssues(own, slot[1], written) : [],
      id: slot ? slot[1] : slug(heading),
      title: heading.replace(/\s*\{[^}]*\}\s*$/, ''),
      // Slots are the user's and the agent's to write; other sections are rebuilt on re-assembly.
      editable: !!slot,
      open: !!slot && (!slotText || slotText.startsWith('*[')),
      text: slot ? (slotText.startsWith('*[') ? '' : slotText) : content,
      placeholder: slot && slotText.startsWith('*[') ? slotText.replace(/^\*\[|\]\*$/g, '') : null,
      // Length against the assembler's target for the section (facts.json length).
      words: own ? wordCount(own) : 0,
      targetWords: slot ? facts?.length?.[slot[1]] ?? null : null,
    });
  }
  const figures = await Promise.all([...body.matchAll(/!\[([^\]]*)\]\(([^)]+)\)(\{#([\w-]+)\})?/g)].map(async (m) => {
    // Figure paths are relative to Reporting/paper; the file API takes project-relative paths.
    const rel = path.posix.normalize(path.posix.join('Reporting/paper', m[2].split(path.sep).join('/')));
    const st = await fs.stat(path.join(projectPath, rel)).catch(() => null);
    return { id: m[4] || slug(m[2]), caption: m[1], path: rel, modified: st?.mtimeMs || 0 };
  }));
  return { exists: true, modified: stat.mtimeMs, sections, figures, notes: await readNotes(projectPath), facts: !!facts, targetWords: facts?.targetWords ?? null };
}

/** The author approves (or withdraws approval of) a section as it reads now. */
export async function approveSection(projectPath, id, approved = true) {
  const paper = await readManuscript(projectPath);
  const section = paper.sections?.find((s) => s.id === id && s.owner !== 'records');
  if (!section) throw new Error(`'${id}' is not a section to approve`);
  if (approved && !section.text) throw new Error('An empty section cannot be approved');
  const approvals = await readJsonFile(approvalsPath(projectPath), {});
  if (approved) approvals[id] = { hash: hashOf(section.text), at: new Date().toISOString() };
  else delete approvals[id];
  await fs.writeFile(approvalsPath(projectPath), `${JSON.stringify(approvals, null, 2)}\n`, 'utf8');
  if (approved) await stampSection(projectPath, id); // the author read it against the current facts
  return readManuscript(projectPath);
}

/** Replace one slot's text; sections rebuilt from the run records cannot be edited here. */
export async function writeSection(projectPath, id, text) {
  if (!/^\w+$/.test(id || '')) throw new Error('section id is required');
  const file = qmdPath(projectPath);
  const raw = await fs.readFile(file, 'utf8');
  const crlf = raw.includes('\r\n');
  const src = raw.replace(/\r\n/g, '\n');
  const re = new RegExp(`(<!-- SLOT:${id} -->\\n?)[\\s\\S]*?(\\n?<!-- /SLOT:${id} -->)`);
  if (!re.test(src)) throw new Error(`'${id}' is not an editable section; leave a note on it instead`);
  const out = src.replace(re, (_, open, close) => `${open.endsWith('\n') ? open : `${open}\n`}${String(text || '').trim()}${close.startsWith('\n') ? close : `\n${close}`}`);
  await fs.writeFile(file, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
  await stampSection(projectPath, id);
  return readManuscript(projectPath);
}

export async function readNotes(projectPath) {
  try {
    const notes = JSON.parse(await fs.readFile(notesPath(projectPath), 'utf8'));
    return Array.isArray(notes) ? notes : [];
  } catch {
    return [];
  }
}

/** Add a note ({target, text}) or update one ({id, status?, text?}). */
export async function saveNote(projectPath, note) {
  const notes = await readNotes(projectPath);
  if (note.id) {
    const n = notes.find((x) => x.id === note.id);
    if (!n) throw new Error(`No note ${note.id}`);
    if (note.status) {
      if (!['open', 'addressed', 'dismissed'].includes(note.status)) throw new Error('status is open, addressed or dismissed');
      n.status = note.status;
    }
    if (typeof note.text === 'string') n.text = note.text.trim();
    n.updatedAt = new Date().toISOString();
  } else {
    if (!note.target || !String(note.text || '').trim()) throw new Error('A note needs a target (section or figure id) and text');
    notes.push({ id: crypto.randomUUID().slice(0, 8), target: note.target, text: String(note.text).trim(), status: 'open', reply: null, at: new Date().toISOString() });
  }
  await fs.mkdir(path.dirname(notesPath(projectPath)), { recursive: true });
  await fs.writeFile(notesPath(projectPath), `${JSON.stringify(notes, null, 2)}\n`, 'utf8');
  return notes;
}
