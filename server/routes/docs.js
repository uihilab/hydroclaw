/**
 * The user guide (docs/guide/*.md), shown on the Docs page; the same files
 * are read on GitHub. Pages are ordered as index.md links them.
 *
 * GET /api/docs         [{ name, title }]
 * GET /api/docs/:name   { name, title, markdown }
 */
import express from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const router = express.Router();
const GUIDE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'guide');

const titleOf = (md, name) => md.match(/^#\s+(.+)$/m)?.[1].trim() || name;

async function readPage(name) {
  if (!/^[a-z0-9-]+$/.test(name)) throw Object.assign(new Error('Bad page name'), { status: 400 });
  return fs.readFile(path.join(GUIDE_DIR, `${name}.md`), 'utf8');
}

router.get('/', async (_req, res) => {
  try {
    const names = (await fs.readdir(GUIDE_DIR)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
    const index = await readPage('index').catch(() => '');
    const linked = [...index.matchAll(/\]\(([a-z0-9-]+)\.md\)/g)].map((m) => m[1]);
    const order = ['index', ...linked.filter((n, i) => names.includes(n) && linked.indexOf(n) === i)];
    const sorted = [...order.filter((n) => names.includes(n)), ...names.filter((n) => !order.includes(n)).sort()];
    res.json(await Promise.all(sorted.map(async (name) => ({ name, title: titleOf(await readPage(name), name) }))));
  } catch (err) {
    res.status(err.code === 'ENOENT' ? 404 : 500).json({ error: err.code === 'ENOENT' ? 'No guide found (docs/guide)' : err.message });
  }
});

router.get('/:name', async (req, res) => {
  try {
    const markdown = await readPage(req.params.name);
    res.json({ name: req.params.name, title: titleOf(markdown, req.params.name), markdown });
  } catch (err) {
    res.status(err.status || (err.code === 'ENOENT' ? 404 : 500)).json({ error: err.code === 'ENOENT' ? 'No such page' : err.message });
  }
});

export default router;
