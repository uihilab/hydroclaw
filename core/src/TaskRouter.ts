import { LLMOrchestrator } from './LLMOrchestrator.js';
import type { Provider } from './LLMOrchestrator.js';
import type { ProjectScope } from './AgentEnvironment.js';

const SERVER_URL = process.env.HYDROCLAW_SERVER_URL || 'http://localhost:3001';
const INTERNAL_TOKEN = process.env.HYDROCLAW_INTERNAL_TOKEN || '';

function authHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(INTERNAL_TOKEN ? { Authorization: `Bearer ${INTERNAL_TOKEN}` } : {}),
  };
}

export interface SkillSummary {
  id: string;
  description: string;
  runtime: string;
  params: any;
  tags?: string[];
  domain?: string;
  intent?: string;
}

/**
 * Classifies a natural-language task against the app's real compute-skill
 * registry, then dispatches execution — both over HTTP to the main server.
 *
 * This deliberately does NOT scan the filesystem or spawn Python itself
 * (that used to live here via SkillLoader/PythonBridge, but it duplicated a
 * more mature, already-built executor at server/routes/hydro-fetch.js — one
 * that handles node/python/shell runtimes generically, with timeouts,
 * singleton guards, and a job registry. Reimplementing that here would only
 * ever reach the 2 mock/demo skills under core/skills and
 * compute/skills/python, not the real production hydro-* skills.
 */
export class TaskRouter {
  constructor(private llm: LLMOrchestrator) {}

  private async listSkills(): Promise<SkillSummary[]> {
    const res = await fetch(`${SERVER_URL}/api/hydro-fetch/skills`, { headers: authHeaders() });
    if (!res.ok) {
      throw new Error(`Failed to list compute skills: HTTP ${res.status}`);
    }
    const data = await res.json();
    return data.skills || [];
  }

  private async runSkill(skillId: string, projectPath: string, payload: any): Promise<any> {
    const res = await fetch(`${SERVER_URL}/api/hydro-fetch/run`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ skillId, projectPath, payload }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { status: 'error', message: body.error || `HTTP ${res.status}`, details: body.details };
    }

    // /run responds as an SSE stream that ends once the job finishes (or
    // errors) — read it fully and pick out the terminal event rather than
    // treating it as an indefinite stream.
    const text = await res.text();
    const events = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => {
        try {
          return JSON.parse(line.slice(5).trim());
        } catch {
          return null;
        }
      })
      .filter((e): e is any => e !== null);

    const terminal = [...events].reverse().find((e) => e.type === 'complete' || e.type === 'error');

    return {
      status: terminal?.type === 'error' ? 'error' : 'success',
      skill: skillId,
      result: terminal,
      events,
    };
  }

  public async route(taskDescription: string, provider: Provider, scope: ProjectScope): Promise<any> {
    console.log(`[TaskRouter] Analyzing intent for task: "${taskDescription}" (provider=${provider})`);

    const registry = await this.listSkills();
    if (registry.length === 0) {
      return { status: 'error', message: 'No compute skills are registered on the server (compute/skills/ is empty or unreachable).' };
    }

    const classification = await this.llm.classifyIntent(taskDescription, registry, provider);
    console.log(`[TaskRouter] Classified intent:`, classification);

    const skill = registry.find((s) => s.id === classification.skill);
    if (!skill) {
      return {
        status: 'unknown',
        message: 'Could not map the request to an available compute skill.',
        availableSkills: registry.map((s) => s.id),
      };
    }

    const params = { ...(classification.params || {}) };
    const bboxCheck = resolveBboxRequirement(skill, params, scope);
    if (bboxCheck.status === 'needs_scope') {
      return bboxCheck;
    }
    if (bboxCheck.bbox) {
      params.bbox = bboxCheck.bbox;
    }

    return this.runSkill(skill.id, scope.projectPath, params);
  }
}

/**
 * If a skill declares a `bbox`-shaped parameter, don't let it silently fall
 * back to whatever internal default the skill script happens to have (e.g.
 * hydro-fetch-aorc defaults to a Southern US bounding box). Prefer a bbox the
 * classifier already extracted from the task text; otherwise use the
 * project's confirmed scope (workflow_brief.json's Scope Confirmation Gate —
 * see AGENTS.md/CLAUDE.md/GEMINI.md); otherwise refuse and say so, rather
 * than proceeding with an unconfirmed guess.
 */
function resolveBboxRequirement(
  skill: SkillSummary,
  params: Record<string, any>,
  scope: ProjectScope,
): { status?: 'needs_scope'; message?: string; bbox?: any } {
  const properties = skill.params?.properties || {};
  const needsBbox = 'bbox' in properties || (skill.params?.required || []).includes('bbox');
  if (!needsBbox) {
    return {};
  }

  if (params.bbox) {
    return {}; // the classifier already extracted one from the task text
  }

  if (scope.spatial) {
    const { lat_min, lat_max, lon_min, lon_max } = scope.spatial;
    return { bbox: { latMin: lat_min, latMax: lat_max, lonMin: lon_min, lonMax: lon_max } };
  }

  return {
    status: 'needs_scope',
    message: `Skill '${skill.id}' needs a geographic bounding box, and this project has no confirmed study region yet (workflow_brief.json.scopeConfirmed is not true). Ask the user for the study region (bounding box or basin/state/HUC name), write it into workflow_brief.json as described in the Scope Confirmation Gate, then retry — do not guess a default bounding box.`,
  };
}
