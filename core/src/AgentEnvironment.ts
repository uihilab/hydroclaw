import * as fs from 'fs';
import * as path from 'path';
import { TaskRouter } from './TaskRouter.js';
import { LLMOrchestrator } from './LLMOrchestrator.js';
import type { Provider } from './LLMOrchestrator.js';

export interface DatasetStatus {
  name: string;
  status: 'local' | 'needs_fetch' | 'unknown';
  location?: string | null;
}

export interface ProjectScope {
  projectPath: string;
  instanceId?: string;
  category?: string;
  dataDirs?: Record<string, any>;
  // {lat_min, lat_max, lon_min, lon_max, crs} — same shape mcp/datasets/*.yaml
  // already uses. Populated by the agent into workflow_brief.json once the
  // user answers the workflow intake form's Study Region question (see the
  // "Scope Confirmation Gate" in AGENTS.md/CLAUDE.md/GEMINI.md) — not present
  // until then.
  spatial?: { lat_min: number; lat_max: number; lon_min: number; lon_max: number; crs?: string };
  datasetsStatus?: DatasetStatus[];
  // True only once the agent has actually walked the user through the scope
  // gate and written spatial/datasetsStatus back — distinguishes "confirmed
  // empty" from "nobody has set this up yet".
  scopeConfirmed?: boolean;
}

function loadProjectScope(projectPath: string): ProjectScope {
  const scope: ProjectScope = { projectPath };

  try {
    const instancePath = path.join(projectPath, 'instance.json');
    if (fs.existsSync(instancePath)) {
      const instance = JSON.parse(fs.readFileSync(instancePath, 'utf8'));
      scope.instanceId = instance.instance_id;
      scope.category = instance.category;
      scope.dataDirs = { Data: instance.Data, Models: instance.Models, Analysis: instance.Analysis };
      if (instance.spatial) {
        scope.spatial = instance.spatial;
      }
    }
  } catch (e) {
    console.warn(`[AgentEnvironment] Failed to read instance.json for ${projectPath}:`, (e as Error).message);
  }

  try {
    const briefPath = path.join(projectPath, 'workflow_brief.json');
    if (fs.existsSync(briefPath)) {
      const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'));
      // workflow_brief.json is the more specific, more recently-confirmed
      // source (the agent writes it interactively per-project); prefer it
      // over whatever instance.json happened to have.
      if (brief.spatial) {
        scope.spatial = brief.spatial;
      }
      if (Array.isArray(brief.datasetsStatus)) {
        scope.datasetsStatus = brief.datasetsStatus;
      }
      scope.scopeConfirmed = !!brief.scopeConfirmed;
    }
  } catch (e) {
    console.warn(`[AgentEnvironment] Failed to read workflow_brief.json for ${projectPath}:`, (e as Error).message);
  }

  return scope;
}

export class AgentEnvironment {
  private memory: Map<string, any>;
  private scope: ProjectScope;
  private router: TaskRouter;
  public llm: LLMOrchestrator;

  constructor(projectPath: string, llm: LLMOrchestrator) {
    this.memory = new Map<string, any>();
    this.scope = loadProjectScope(projectPath);
    this.llm = llm;
    this.router = new TaskRouter(this.llm);
  }

  public setMemory(key: string, value: any): void {
    this.memory.set(key, value);
  }

  public getMemory(key: string): any {
    return this.memory.get(key);
  }

  public async evaluateTask(taskDescription: string, provider: Provider): Promise<any> {
    console.log(`[AgentEnvironment] Evaluating task in scope:`, this.scope);
    return this.router.route(taskDescription, provider, this.scope);
  }

  public cleanup() {
    // No child processes to tear down anymore — execution happens on the main
    // server via HTTP, not via a locally-spawned Python bridge.
  }
}
