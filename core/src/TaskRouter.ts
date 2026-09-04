import { AgentEnvironment } from './AgentEnvironment';
import { PythonBridge } from './PythonBridge';
import { LLMOrchestrator } from './LLMOrchestrator';
import { SkillLoader, SkillMetadata } from './SkillLoader';
import * as path from 'path';

export class TaskRouter {
  private pythonBridge: PythonBridge;
  private llm: LLMOrchestrator;
  private loader: SkillLoader;

  constructor(llm: LLMOrchestrator) {
    this.pythonBridge = new PythonBridge();
    this.llm = llm;
    this.loader = new SkillLoader();
    
    // Dynamically scan the skills directory to build the registry
    const jsSkillsPath = path.resolve(__dirname, '../../skills/javascript');
    const pySkillsPath = path.resolve(__dirname, '../../../compute/skills/python');
    
    this.loader.scanDirectory(jsSkillsPath);
    this.loader.scanDirectory(pySkillsPath);
    
    console.log(`[TaskRouter] Initialized with ${this.loader.getRegistry().length} dynamically loaded skills.`);
  }

  public async route(taskDescription: string, env: AgentEnvironment): Promise<any> {
    console.log(`[IntentClassifier] Using LLM to analyze intent for task: "${taskDescription}"`);
    
    const registry = this.loader.getRegistry();
    if (registry.length === 0) {
      return { status: 'error', message: 'No skills found in the registry. Please add .skill.json files to the skills directories.' };
    }

    // Semantic Intent Classification via LLM using the dynamically loaded registry
    const classification = await this.llm.classifyIntent(taskDescription, registry);
    console.log(`[IntentClassifier] LLM Classified Intent:`, classification);

    const skill = registry.find(s => s.namespace === classification.skill);
    
    if (!skill) {
      return { status: 'unknown', message: 'The LLM could not map the request to an available skill.' };
    }

    if (skill.runtime === 'javascript') {
      return this.executeJavaScriptSkill(skill, classification.params);
    } else if (skill.runtime === 'python') {
      return this.delegateToPython(skill, classification.params);
    } else {
       return { status: 'error', message: `Unsupported runtime: ${skill.runtime}` };
    }
  }

  private async executeJavaScriptSkill(skill: SkillMetadata, payload: any): Promise<any> {
    console.log(`[TaskRouter] Routing to native JavaScript Skill: ${skill.namespace}`);
    try {
      // Dynamically import the native JS library module
      const module = await import(skill.entrypoint);
      
      // We expect JS skills to export a default function or a 'run' function
      const result = module.default ? await module.default(payload) : await module.run(payload);
      
      return { 
        status: 'success', 
        runtime: 'javascript',
        skill: skill.namespace,
        result: result
      };
    } catch (e) {
      console.error(`[TaskRouter] JavaScript execution failed:`, e);
      return { status: 'error', message: `JavaScript execution failed: ${e.message}` };
    }
  }

  private async delegateToPython(skill: SkillMetadata, payload: any): Promise<any> {
    console.log(`[TaskRouter] Delegating heavy compute to Python Skill: ${skill.namespace}`);
    try {
      // We send the entrypoint to the Python bridge so it can dynamically load the module
      const result = await this.pythonBridge.executeTask('dynamic_load', {
        entrypoint: skill.entrypoint,
        payload: payload
      });
      result.runtime = 'python';
      return result;
    } catch (e) {
      console.error(`[TaskRouter] Python delegation failed:`, e);
      return { status: 'error', message: 'Python execution failed' };
    }
  }

  public cleanup() {
    this.pythonBridge.close();
  }
}
