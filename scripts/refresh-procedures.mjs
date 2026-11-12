#!/usr/bin/env node
// Also writes one procedure per capability (skills/capabilities/<domain>/<id>.md) from the method
// graph: inputs, outputs, parameters, methods with their procedure, references and validation,
// what runs each, assumptions with their checks, and where its data come from and go. They are
// plain .md files, not SKILL.md, so studies do not load them into every agent turn; the agent
// gets the same content on demand from `hydro describe_capability`.
//
// Writes the "What runs" section of every agent procedure (skills/<name>/SKILL.md) from what
// actually runs: the method library (compute/methods/lib: package calls and reviewed scripts)
// and the runnable skills (compute/skills). For each capability the procedure names under
// "## Tools" it lists the methods a plan step runs without agent-written code, and whether each
// was tested; the rest are listed as not running yet. Run it after adding to the library or a
// skill so the procedures never claim less (or more) than what runs.
//
//   node scripts/refresh-procedures.mjs           rewrite the sections
//   node scripts/refresh-procedures.mjs --check   exit 1 if any section is out of date
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadGraph, describeCapability } from '../server/utils/graph.js';
import { libraryEntries } from '../server/utils/methodLibrary.js';
import { listSkills } from '../server/utils/skillRunner.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'skills');
const START = '<!-- what-runs:start -->';
const END = '<!-- what-runs:end -->';
const RUNTIME = { python: 'Python', r: 'R', node: 'JavaScript' };

const graph = loadGraph({});
const runs = new Map();   // capability -> [text]
const add = (cap, text) => { if (graph.capabilities[cap]) (runs.get(cap) || runs.set(cap, []).get(cap)).push(text); };
for (const e of await libraryEntries()) {
  const method = e.id.split('@')[0];
  const cap = e.capability || graph.methods[e.id]?.capability || graph.methods[method]?.capability;
  add(cap, `\`${method}\` (${e.call ? 'package call' : 'library script'}, ${RUNTIME[e.runtime] || e.runtime}${e.tested ? ', tested' : ''})`);
}
for (const s of await listSkills()) {
  for (const cap of s.capabilities || []) add(cap, `\`${s.id}\` (skill${s.validation ? ', validated' : ''})`);
}

function toolsOf(md) {
  const section = md.match(/## Tools\s*\n([\s\S]*?)(?=\n## |$)/)?.[1] || '';
  return [...new Set([...section.matchAll(/`([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)`/g)].map((x) => x[1]).filter((id) => graph.capabilities[id]))];
}

function section(tools) {
  const lines = [START, '## What runs',
    'Generated from the method library and the runnable skills by `scripts/refresh-procedures.mjs`; do not edit by hand. A plan step runs these without agent-written code; `tested` means the entry was checked against a published or independent result. Code the agent writes for anything else passes the script guard before it runs.'];
  const none = [];
  for (const cap of tools) {
    const list = [...new Set(runs.get(cap) || [])];
    if (list.length) lines.push(`- \`${cap}\`: ${list.join('; ')}`);
    else none.push(`\`${cap}\``);
  }
  if (none.length) lines.push(`- Nothing runs yet: ${none.join(', ')}. \`hydro describe_capability\` lists their methods and packages for \`run_method\`.`);
  lines.push('- Each capability has its own procedure (methods with references, parameters, checks, what runs): `hydro describe_capability` with its id, or `skills/capabilities/<domain>/<id>.md`.');
  lines.push(END);
  return lines.join('\n');
}

const check = process.argv.includes('--check');
let stale = 0;
// ── One domain procedure per graph domain (skills/hydro-<domain>/SKILL.md) ────
// Every capability of the domain by family, with the points that span a family's capabilities
// (familyGuidance in the domain file). Studies link these, so the agent sees one entry per domain
// and reads a capability's own procedure through describe_capability.
const GENERATED = '<!-- generated: domain procedure -->';
export const domainSkill = (dom) => `hydro-${dom === 'glue' ? 'connectivity' : dom.replace(/_/g, '-')}`;
const GRAPH_DIR = path.join(ROOT, 'compute', 'graph');
const domainFiles = [...fs.readdirSync(path.join(GRAPH_DIR, 'domains')).map((f) => path.join(GRAPH_DIR, 'domains', f)), path.join(GRAPH_DIR, 'glue.json')]
  .filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
for (const dj of domainFiles) {
  const dom = dj.domain;
  const label = (dj.label || dom).split(':')[0];
  const fg = dj.familyGuidance || {};
  const out = ['---', `name: ${domainSkill(dom)}`, `description: ${label}: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.`, `domain: ${dom}`, '---', '',
    `# ${label}`, '', GENERATED,
    `Generated from the method graph (\`compute/graph\`) by \`scripts/refresh-procedures.mjs\`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: \`hydro describe_capability\` with its id.`];
  if ((fg['*'] || []).length) { out.push('', '## Across the domain'); for (const x of fg['*']) out.push(`- ${x}`); }
  out.push('', '## Tools');
  for (const [fam, famLabel] of Object.entries(dj.families || {})) {
    const list = Object.entries(dj.capabilities || {}).filter(([, c]) => c.family === fam && (!c.layer || c.layer === 'core'));
    if (!list.length) continue;
    out.push('', `### ${typeof famLabel === 'string' ? famLabel : famLabel.label || fam}`);
    for (const x of fg[fam] || []) out.push(`- ${x}`);
    if ((fg[fam] || []).length) out.push('');
    out.push(list.map(([id, c]) => `- \`${id}\`: ${c.label}`).join('\n'));
  }
  const text = `${out.join('\n')}\n`;
  const file = path.join(DIR, domainSkill(dom), 'SKILL.md');
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) continue;
  stale++;
  if (check) { console.log(`out of date: skills/${domainSkill(dom)}/SKILL.md`); continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
for (const name of fs.readdirSync(DIR).sort()) {
  const file = path.join(DIR, name, 'SKILL.md');
  if (!fs.existsSync(file)) continue;
  const raw = fs.readFileSync(file, 'utf8');
  if (raw.includes(GENERATED)) continue;   // capability procedures say what runs
  const crlf = raw.includes('\r\n');
  const md = raw.replace(/\r\n/g, '\n');
  const tools = toolsOf(md);
  let next;
  const block = tools.length ? section(tools) : '';
  const at = md.indexOf(START);
  if (at >= 0) {
    const end = md.indexOf(END, at) + END.length;
    next = block ? md.slice(0, at) + block + md.slice(end) : md.slice(0, at).replace(/\n+$/, '\n') + md.slice(end).replace(/^\n+/, '\n');
  } else if (block) {
    // after the Tools section, before the next heading
    const m = /## Tools\s*\n[\s\S]*?(?=\n## |$)/.exec(md);
    const cut = m.index + m[0].length;
    next = `${md.slice(0, cut).replace(/\n+$/, '')}\n\n${block}\n${md.slice(cut)}`;
  } else continue;
  if (next === md) continue;
  stale++;
  if (check) { console.log(`out of date: skills/${name}/SKILL.md`); continue; }
  fs.writeFileSync(file, crlf ? next.replace(/\n/g, '\r\n') : next);
  console.log(`updated skills/${name}/SKILL.md (${tools.length} capabilities, ${tools.filter((t) => runs.has(t)).length} run)`);
}
// ── One procedure per capability ─────────────────────────────────────────────
const CAP_DIR = path.join(DIR, 'capabilities');
const DOMAIN_NAME = Object.fromEntries(Object.entries(graph.domains).map(([id, d]) => [id, (d.label || id).split(':')[0]]));
const domainProcs = new Map();   // capability -> domain procedures that name it
for (const name of fs.readdirSync(DIR)) {
  const f = path.join(DIR, name, 'SKILL.md');
  if (!fs.existsSync(f)) continue;
  for (const id of toolsOf(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))) (domainProcs.get(id) || domainProcs.set(id, []).get(id)).push(name);
}
const lib = await libraryEntries();
const skillList = await listSkills();
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const capLabel = (id) => graph.capabilities[id]?.label || id;
function capProcedure(id) {
  const d = describeCapability(graph, id);
  const c = graph.capabilities[id];
  const famLabel = graph.families?.[`${c.domain}/${c.family}`]?.label || c.family;
  const out = ['---', `name: ${id}`, `description: ${cell(d.label)} (${DOMAIN_NAME[d.domain] || d.domain}).`, '---', '', `# ${d.label}`, '',
    `\`${id}\` · ${DOMAIN_NAME[d.domain] || d.domain} · ${famLabel}. Generated from the method graph and the method library by \`scripts/refresh-procedures.mjs\`; do not edit by hand.`];
  const procs = domainProcs.get(id) || [];
  const g = c.guidance || {};
  out.push('', '## Inputs and outputs');
  for (const [k, v] of Object.entries(d.in || {})) out.push(`- In \`${k}\`: \`${v}\``);
  if (!Object.keys(d.in || {}).length) out.push('- No inputs: a data source.');
  for (const [k, v] of Object.entries(d.out || {})) out.push(`- Out \`${k}\`: \`${v}\``);
  const params = Object.entries(c.params || {});
  if (params.length) {
    out.push('', '## Parameters', '| Parameter | Type | Default | Notes |', '|---|---|---|---|');
    for (const [k, v] of params) out.push(`| \`${k}\` | ${cell(v.type || '')}${v.enum ? ` (${v.enum.join(', ')})` : ''} | ${v.default !== undefined ? `\`${cell(JSON.stringify(v.default))}\`` : ''} | ${cell(v.description || '')} |`);
  }
  const skillsHere = skillList.filter((x) => (x.capabilities || []).includes(id) && !d.methods.some((m) => graph.methods[m.id]?.skill === x.id));
  out.push('', '## Methods');
  if (!d.methods.length) out.push('No method yet.');
  if (g.choose) out.push(g.choose);
  for (const m of d.methods) {
    const gm = graph.methods[m.id] || {};
    const entries = lib.filter((e) => e.id.split('@')[0] === m.id && (!e.capability || e.capability === id));
    const sk = gm.skill ? skillList.find((x) => x.id === gm.skill) : null;
    const runs = [...entries.map((e) => `${e.call ? `package call \`${e.call.function}\`` : `library script \`${e.file}\``}${e.tested ? `, tested: ${cell(e.tested)}` : ', not yet tested'}`),
      ...(sk ? [`skill \`${sk.id}\`${sk.validation ? ', validated' : ''}`] : [])];
    out.push('', `### ${m.label} (\`${m.id}\`)`);
    if (m.when) out.push(`Use when: ${m.when}`, '');
    if (m.procedure) out.push(m.procedure);
    for (const a of m.assumptions || []) out.push(`- Assumes ${a.label || a.id}${a.tests.length ? `: checked by ${a.tests.map((t) => `\`${t}\``).join(', ')}` : ': no check in the graph; state it as a limitation'}`);
    if (m.citations?.length) out.push(`- References: ${m.citations.map((r) => `${r.id} (${cell(r.cite || '')})`).join('; ')}`);
    if (m.implementations.length) out.push(`- Implementations: ${m.implementations.map((i) => `\`${i}\``).join(', ')}`);
    if (m.validation.length) out.push(`- Validation sources: ${m.validation.map(cell).join('; ')}`);
    out.push(`- Runs: ${runs.length ? runs.join('; ') : skillsHere.length ? `through ${skillsHere.map((x) => `\`${x.id}\``).join(', ')} (no separate library entry)` : 'nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks'}`);
  }
  if ((g.gaps || []).length) { out.push('', '## Not in the graph yet'); for (const x of g.gaps) out.push(`- ${x}`); }
  if (skillsHere.length) out.push('', `Skills that run this capability: ${skillsHere.map((x) => `\`${x.id}\`${x.validation ? ' (validated)' : ''}`).join(', ')}.`);
  if (d.assumptions.length) {
    out.push('', '## Assumptions and their checks');
    for (const a of d.assumptions) out.push(`- ${a.label || a.id}${a.tests.length ? `: checked by ${a.tests.map((t) => `\`${t}\``).join(', ')}` : ': no check in the graph; state it as a limitation'}`);
  }
  for (const [key, title] of [['checks', 'Checks'], ['report', 'Reporting'], ['pitfalls', 'Pitfalls']]) {
    if (!(g[key] || []).length) continue;
    out.push('', `## ${title}`);
    for (const x of g[key]) out.push(`- ${x}`);
  }
  const fetched = Object.entries(graph.datasets).filter(([, x]) => x.fetch === id && (!x.layer || x.layer === 'core'));
  if (fetched.length) {
    out.push('', '## Datasets');
    for (const [did, x] of fetched) {
      const cov = x.coverage ? [x.coverage.space, x.coverage.time, x.coverage.resolution].filter(Boolean).join(', ') : '';
      out.push('', `### ${x.label} (\`${did}\`)`);
      out.push(`${[x.provider, cov].filter(Boolean).join('. ')}${x.access?.auth && x.access.auth !== 'none' ? `. Access needs credentials (${x.access.auth}).` : '.'}${x.references?.length ? ` Cite ${x.references.join(', ')}.` : ''}`);
      for (const n of x.notes || []) out.push(`- ${n}`);
    }
  }
  const fb = d.fedBy || {};
  const from = [...(fb.datasets || []).map((x) => `dataset \`${x}\``), ...(fb.capabilities || []).map((x) => `\`${x}\` (${capLabel(x)})`)];
  const to = (d.feedsAll || d.feeds || []).map((x) => `\`${x}\` (${capLabel(x)})`);
  if (from.length || to.length || (fb.transforms || []).length) {
    out.push('', '## Where its data come from and go');
    if (from.length) out.push(`- Fed by: ${from.join(', ')}`);
    if ((fb.transforms || []).length) out.push(`- Shared transforms that can prepare its input: ${fb.transforms.map((x) => `\`${x}\``).join(', ')}`);
    if (to.length) out.push(`- Feeds: ${to.join(', ')}`);
    if ((d.feedsGeneric || []).length) out.push(`- Also accepted by ${d.feedsGeneric.length} analyses that take any series.`);
  }
  return `${out.join('\n')}\n`;
}
const wanted = new Set();
for (const id of Object.keys(graph.capabilities)) {
  const c = graph.capabilities[id];
  if (c.layer && c.layer !== 'core') continue;
  const file = path.join(CAP_DIR, c.domain, `${id}.md`);
  wanted.add(path.resolve(file));
  const text = capProcedure(id);
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old === text) continue;
  stale++;
  if (check) { console.log(`out of date: ${path.relative(ROOT, file)}`); continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
// procedures of capabilities that left the graph
if (fs.existsSync(CAP_DIR)) for (const dom of fs.readdirSync(CAP_DIR)) for (const f of fs.readdirSync(path.join(CAP_DIR, dom))) {
  const full = path.resolve(CAP_DIR, dom, f);
  if (f.endsWith('.md') && !wanted.has(full)) { stale++; if (check) console.log(`left the graph: ${path.relative(ROOT, full)}`); else fs.rmSync(full); }
}
console.log(`${wanted.size} capability procedures in skills/capabilities/.`);

if (check && stale) process.exit(1);
if (!stale) console.log('All procedures are up to date.');
