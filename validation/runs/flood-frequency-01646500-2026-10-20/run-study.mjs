import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, planSummary, toPipelineTasks } from '../../../server/utils/planner.js';
import { launchSwarm } from '../../../server/routes/hydro-swarm.js';

const projectPath = path.dirname(fileURLToPath(import.meta.url));
const plan = await buildPlan({
  projectPath,
  recipeId: 'flood-frequency',
  overrides: { peaks: 'local-validation-peaks' },
  checkData: false,
});
console.log(planSummary(plan));
if (plan.status !== 'ready') throw new Error(`Study plan is ${plan.status}`);
const started = await launchSwarm({
  objective: plan.title,
  projectPath,
  budget: { maxWorkers: 4, maxWallTimeMin: 10 },
  tasks: toPipelineTasks(plan).map((task) => ({ ...task, noCache: true })),
  planFile: '.hydroclaw/plan.json',
});
console.log(`Pipeline ${started.swarmId} started (${started.taskCount} tasks).`);
const statusFile = path.join(projectPath, '.hydroclaw', 'pipelines', `${started.swarmId}.json`);
const deadline = Date.now() + 5 * 60_000;
let state;
while (Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  try { state = JSON.parse(await fs.readFile(statusFile, 'utf8')); } catch {}
  if (state && state.status !== 'running') break;
}
if (!state || state.status === 'running') throw new Error('Timed out waiting for pipeline; inspect the persisted pipeline session.');
console.log(JSON.stringify({ swarmId: state.swarmId, status: state.status, startedAt: state.startedAt, completedAt: state.completedAt, tasks: state.tasks.map(({ id, skill, status, claims, error, output }) => ({ id, skill, status, claims, error, output })) }, null, 2));
if (state.status !== 'complete') process.exitCode = 1;
