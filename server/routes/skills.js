/**
 * Agent skills (skills/<name>/SKILL.md): short procedures an agent reads when
 * a task needs them. They are linked into every study; computation itself
 * goes through the method graph and the compute skills.
 *
 * GET /api/skills         [{ name, description, group, tools, gaps, lines }]
 * GET /api/skills/:name   { name, markdown }
 */
import express from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadGraph } from '../utils/graph.js';

const router = express.Router();
const SKILLS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills');

const GROUPS = [
  ['Data', (n) => n.startsWith('hydro-fetch-')],
  ['Spatial and figures', (n) => /spatial|remote-sensing|maps|plots/.test(n)],
  ['Writing and review', (n) => /paper|replication/.test(n)],
  ['Analysis', () => true],
];

function frontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out = {};
  for (const line of (m?.[1] || '').split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

// Graph capabilities the skill names under "## Tools", and the methods it
// says have no HydroClaw tool yet.
function toolsOf(md, graph) {
  const section = md.match(/## Tools\s*\n([\s\S]*?)(?=\n## |$)/)?.[1] || '';
  const ids = [...section.matchAll(/`([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)`/g)].map((x) => x[1]);
  const tools = [...new Set(ids.filter((id) => graph.capabilities[id]))];
  const gaps = (md.match(/No tool yet[^:\n]*:\s*([^\n]+)/i)?.[1] || '').replace(/\s*Follow step 4.*$/, '').trim();
  return { tools, gaps };
}

async function readSkill(name) {
  if (!/^[a-z0-9-]+$/.test(name)) throw Object.assign(new Error('Bad skill name'), { status: 400 });
  return fs.readFile(path.join(SKILLS_DIR, name, 'SKILL.md'), 'utf8');
}

router.get('/', async (_req, res) => {
  try {
    const dirs = (await fs.readdir(SKILLS_DIR, { withFileTypes: true })).filter((d) => d.isDirectory());
    const graph = loadGraph();
    const skills = [];
    for (const d of dirs) {
      const md = await readSkill(d.name).catch(() => null);
      if (!md) continue;
      const fm = frontmatter(md);
      skills.push({
        name: d.name,
        description: fm.description || '',
        group: GROUPS.find(([, test]) => test(d.name))[0],
        ...toolsOf(md, graph),
        lines: md.split('\n').length,
      });
    }
    res.json(skills.sort((a, b) => a.name.localeCompare(b.name)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:name', async (req, res) => {
  try {
    res.json({ name: req.params.name, markdown: await readSkill(req.params.name) });
  } catch (err) {
    res.status(err.status || (err.code === 'ENOENT' ? 404 : 500)).json({ error: err.code === 'ENOENT' ? 'No such skill' : err.message });
  }
});

export default router;
