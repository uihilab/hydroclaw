import { test, expect, type APIRequestContext } from '@playwright/test';
import jwt from 'jsonwebtoken';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const JWT_SECRET = process.env.JWT_SECRET || 'claude-ui-dev-secret-change-in-production';
const MAX_USER_ID_SCAN = Number(process.env.PLAYWRIGHT_MAX_USER_ID_SCAN || 10);

async function getAuthToken(request: APIRequestContext): Promise<string> {
  const statusResponse = await request.get('/api/auth/status');
  const status = await statusResponse.json();
  if (status.needsSetup) {
    const response = await request.post('/api/auth/register', {
      data: { username: `hydro-plan-${Date.now()}`, password: 'hydro-plan-password-123' },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).token;
  }

  for (let userId = 1; userId <= MAX_USER_ID_SCAN; userId += 1) {
    const token = jwt.sign({ userId, username: `playwright-${userId}` }, JWT_SECRET);
    const response = await request.get('/api/auth/user', { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok()) return token;
  }
  throw new Error('Could not obtain a HydroClaw API token for the plan workflow check.');
}

test('Hydro plan API builds, runs, and records a study pipeline', async ({ request }) => {
  test.setTimeout(120_000);
  const token = await getAuthToken(request);
  const headers = { Authorization: `Bearer ${token}` };
  const projectPath = await fs.mkdtemp(path.join(os.tmpdir(), 'hydroclaw-plan-'));

  try {
    const skillDir = path.join(projectPath, '.hydroclaw', 'skills', 'playwright-smoke');
    const recipeDir = path.join(projectPath, '.hydroclaw', 'recipes');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.mkdir(recipeDir, { recursive: true });
    await fs.writeFile(path.join(skillDir, 'skill.json'), JSON.stringify({
      id: 'playwright-smoke', name: 'Playwright smoke skill', runtime: 'node', entrypoint: 'run.mjs',
      capabilities: ['test.smoke'], method: 'Deterministic pipeline smoke test', references: [],
    }));
    await fs.writeFile(path.join(skillDir, 'run.mjs'), `console.log(JSON.stringify({type:'complete',result:{message:'pipeline-smoke-ok'}}));\n`);
    await fs.writeFile(path.join(recipeDir, 'playwright-smoke.json'), JSON.stringify({
      id: 'playwright-smoke', title: 'Playwright pipeline smoke test',
      question: 'Does a local compute skill execute and produce a recorded result?',
      steps: [{ id: 'smoke', capability: 'test.smoke', purpose: 'Run the deterministic test skill', params: {} }],
    }));

    const build = await request.post('/api/hydro-plan/plan', {
      headers,
      data: { projectPath, recipeId: 'playwright-smoke', checkData: false },
    });
    expect(build.ok()).toBeTruthy();
    const built = await build.json();
    expect(built.plan.recipe.id).toBe('playwright-smoke');
    expect(built.plan.status).toBe('ready');
    expect(built.plan.steps.map((step: { id: string }) => step.id)).toEqual(['smoke']);

    const saved = await request.get(`/api/hydro-plan/plan?projectPath=${encodeURIComponent(projectPath)}`, { headers });
    expect(saved.ok()).toBeTruthy();
    const persisted = await saved.json();
    expect(persisted.plan.createdAt).toBe(built.plan.createdAt);

    const launch = await request.post('/api/hydro-plan/run', { headers, data: { projectPath } });
    expect(launch.ok()).toBeTruthy();
    const { swarmId } = await launch.json();
    expect(swarmId).toBeTruthy();

    let state: { status: string; tasks: { id: string; status: string; output?: unknown }[] } | null = null;
    await expect.poll(async () => {
      const response = await request.get(
        `/api/hydro-swarm/${encodeURIComponent(swarmId)}/status?projectPath=${encodeURIComponent(projectPath)}`,
        { headers },
      );
      expect(response.ok()).toBeTruthy();
      const current = await response.json();
      state = current;
      return current.status;
    }, { timeout: 30000, intervals: [250, 500, 1000] }).not.toBe('running');
    expect(state).not.toBeNull();
    expect(state!.status).toBe('complete');
    expect(state!.tasks).toHaveLength(1);
    expect(state!.tasks[0].status).toBe('complete');
  } finally {
    await fs.rm(projectPath, { recursive: true, force: true });
  }
});
