import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, planSummary, toPipelineTasks } from '../../../server/utils/planner.js';
import { launchSwarm } from '../../../server/routes/hydro-swarm.js';
const projectPath = path.dirname(fileURLToPath(import.meta.url));
const plan = await buildPlan({ projectPath, recipeId: 'drought-characterization', overrides: { climate: 'local-validation-climate' }, checkData: false });
console.log(planSummary(plan));
if (plan.status !== 'ready') throw new Error(`Plan is ${plan.status}`);
const { swarmId } = await launchSwarm({ objective: plan.title, projectPath, budget: { maxWorkers: 4, maxWallTimeMin: 10 }, tasks: toPipelineTasks(plan).map((task) => ({ ...task, noCache: true })), planFile: '.hydroclaw/plan.json' });
const file = path.join(projectPath, '.hydroclaw', 'pipelines', `${swarmId}.json`);
const deadline = Date.now() + 10 * 60_000; let state;
while (Date.now() < deadline) { await new Promise((r) => setTimeout(r, 500)); try { state = JSON.parse(await fs.readFile(file, 'utf8')); } catch {} if (state && state.status !== 'running') break; }
if (!state || state.status === 'running') throw new Error('Timed out; inspect the saved pipeline.');
console.log(JSON.stringify({ swarmId, status: state.status, tasks: state.tasks.map(({id,skill,status,claims,error,output}) => ({id,skill,status,claims,error,output})) }, null, 2));
if (state.status !== 'complete') process.exitCode = 1;
