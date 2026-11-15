// Groups a study's changed files by what they are, for the Versions tab.
export const CHANGE_GROUPS = [
  { id: 'scope', label: 'Scope' },
  { id: 'plans', label: 'Plans' },
  { id: 'scripts', label: 'Scripts' },
  { id: 'runs', label: 'Run records' },
  { id: 'results', label: 'Results' },
  { id: 'manuscript', label: 'Manuscript' },
  { id: 'data', label: 'Data requests' },
  { id: 'other', label: 'Other' }
];

export function changeGroupOf(filePath) {
  const p = String(filePath || '').replace(/\\/g, '/').replace(/^"|"$/g, '').replace(/^\.\//, '');
  if (p === 'workflow_brief.json' || p === '.hydroclaw/questions.json') return 'scope';
  if (p.startsWith('.hydroclaw/questions/')) return 'plans';
  if (p.startsWith('.hydroclaw/scripts/') || p.startsWith('.hydroclaw/pipelines/')) return 'scripts';
  if (p.startsWith('.hydroclaw/runs/')) return 'runs';
  if (p.startsWith('Analysis/')) return 'results';
  if (p.startsWith('Reporting/')) return 'manuscript';
  if (/^Data\/.+\/dataset\.json$/.test(p)) return 'data';
  return 'other';
}

// entries: [{ path, status }] -> [{ id, label, entries }] in CHANGE_GROUPS order, empty groups dropped.
export function groupChanges(entries) {
  const byGroup = new Map(CHANGE_GROUPS.map((g) => [g.id, []]));
  for (const entry of entries) byGroup.get(changeGroupOf(entry.path)).push(entry);
  return CHANGE_GROUPS
    .map((g) => ({ ...g, entries: byGroup.get(g.id) }))
    .filter((g) => g.entries.length > 0);
}
