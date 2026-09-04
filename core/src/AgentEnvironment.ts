import { TaskRouter } from './TaskRouter';
import { LLMOrchestrator } from './LLMOrchestrator';

export class AgentEnvironment {
  private memory: Map<string, any>;
  private spatialTemporalScope: any;
  private router: TaskRouter;
  public llm: LLMOrchestrator;

  constructor(scope: any, llm: LLMOrchestrator) {
    this.memory = new Map<string, any>();
    this.spatialTemporalScope = scope;
    this.llm = llm;
    this.router = new TaskRouter(this.llm);
  }

  public setMemory(key: string, value: any): void {
    this.memory.set(key, value);
  }

  public getMemory(key: string): any {
    return this.memory.get(key);
  }

  public async evaluateTask(taskDescription: string): Promise<any> {
    console.log(`[AgentEnvironment] Evaluating task in scope:`, this.spatialTemporalScope);
    
    // Delegate to the router to determine what sub-tasks to run
    const result = await this.router.route(taskDescription, this);
    return result;
  }
  
  public cleanup() {
    this.router.cleanup();
  }
}
