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

/**
 * Write agent instruction template files into a project directory.
 * Copies static .md templates from this directory.
 * Skips any file that already exists so user customizations are preserved —
 * unless it's an outdated template (see RETIRED_TEMPLATE_MARKERS), in which
 * case it's backed up to <file>.bak and replaced.
 * @param {string} projectPath - Absolute path to the project directory.
 */
export async function writeProjectTemplates(projectPath) {
  // Never write research-project templates into HydroClaw's own install folder.
  const rel = path.relative(path.resolve(__dirname, '..', '..'), path.resolve(projectPath));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return;
  for (const { src, dest } of TEMPLATES) {
    const destPath = path.join(projectPath, dest);
    try {
      const existing = await fs.readFile(destPath, 'utf8').catch(() => null);
      if (existing !== null) {
        if (!RETIRED_TEMPLATE_MARKERS.some((m) => existing.includes(m))) continue;
        await fs.writeFile(`${destPath}.bak`, existing, 'utf8');
      }

      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.copyFile(path.join(__dirname, src), destPath);
    } catch (err) {
      console.error(`[templates] Failed to write ${dest}:`, err.message);
    }
  }
}
