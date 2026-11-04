import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Agent instruction templates copied into each new study.
 * Each entry maps a source template to its destination path relative to the project root.
 */
const TEMPLATES = [
  { src: 'CLAUDE.md', dest: 'CLAUDE.md' },
  { src: 'cursor-project.md', dest: path.join('.cursor', 'rules', 'project.md') },
  { src: 'AGENTS.md', dest: 'AGENTS.md' },
  { src: 'GEMINI.md', dest: 'GEMINI.md' },
];

// Names that only appear in retired template versions: an existing file that
// still contains one points agents at tools/skills that no longer exist.
const RETIRED_TEMPLATE_MARKERS = ['execute_hydro_task', 'session-mode=workspace_qa', 'inno-pipeline-planner', 'POST /api/hydro-swarm/launch', 'call once per session to see each skill', 'Pipeline Task List', 'the script is archived with the run', 'If external data is needed, copy or symlink it into the project', 'Write only the marked slots'];

const norm = (s) => s.replace(/\r\n/g, '\n');
const sha = (s) => crypto.createHash('sha256').update(norm(s)).digest('hex');
const recordFile = (projectPath) => path.join(projectPath, '.hydroclaw', 'templates.json');

/**
 * For a study written before HydroClaw recorded what it wrote: true when the
 * template only added words, i.e. every line of the old file is in the
 * template or appears, word for word and in order, inside one of its lines.
 * A line the user rewrote or added fails the test, and the file is left alone.
 */
function onlyAdditions(old, template) {
  const lines = norm(template).split('\n');
  const have = new Set(lines);
  const words = (l) => l.split(/\s+/).filter(Boolean);
  const within = (a, b) => { let i = 0; for (const w of b) if (i < a.length && w === a[i]) i += 1; return i === a.length; };
  return norm(old).split('\n').every((l) => !l.trim() || have.has(l) || lines.some((t) => within(words(l), words(t))));
}

/**
 * Write agent instruction template files into a project directory. A file the
 * user has edited is never replaced. A file HydroClaw wrote and nobody changed
 * since (its hash in .hydroclaw/templates.json) follows the current template;
 * so does an older file whose only differences are words the template added,
 * or one from a retired template version (RETIRED_TEMPLATE_MARKERS). A
 * replaced file is kept as <file>.bak.
 * @param {string} projectPath - Absolute path to the project directory.
 */
export async function writeProjectTemplates(projectPath) {
  // Never write research-project templates into HydroClaw's own install folder.
  const rel = path.relative(path.resolve(__dirname, '..', '..'), path.resolve(projectPath));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return;
  const record = JSON.parse(await fs.readFile(recordFile(projectPath), 'utf8').catch(() => '{}'));
  let changed = false;
  for (const { src, dest } of TEMPLATES) {
    const destPath = path.join(projectPath, dest);
    try {
      const template = await fs.readFile(path.join(__dirname, src), 'utf8');
      const existing = await fs.readFile(destPath, 'utf8').catch(() => null);
      const key = dest.split(path.sep).join('/');
      if (existing !== null) {
        if (sha(existing) === sha(template)) {
          if (record[key] !== sha(template)) { record[key] = sha(template); changed = true; }
          continue;
        }
        const retired = RETIRED_TEMPLATE_MARKERS.some((m) => existing.includes(m));
        const untouched = record[key] ? record[key] === sha(existing) : onlyAdditions(existing, template);
        if (!retired && !untouched) continue;
        await fs.writeFile(`${destPath}.bak`, existing, 'utf8');
      }
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.writeFile(destPath, template, 'utf8');
      record[key] = sha(template);
      changed = true;
    } catch (err) {
      console.error(`[templates] Failed to write ${dest}:`, err.message);
    }
  }
  if (changed) {
    await fs.mkdir(path.dirname(recordFile(projectPath)), { recursive: true }).catch(() => {});
    await fs.writeFile(recordFile(projectPath), JSON.stringify(record, null, 2)).catch(() => {});
  }
}
