import { AgentEnvironment } from './AgentEnvironment.js';
import { LLMOrchestrator } from './LLMOrchestrator.js';
import type { Provider } from './LLMOrchestrator.js';

async function runSimulatedConversation() {
  console.log("==========================================");
  console.log("HydroClaw Dynamic Generalization Test");
  console.log("==========================================");

  // Requires the main HydroClaw server running locally (HYDROCLAW_SERVER_URL,
  // default http://localhost:3001) — classification and skill execution both
  // go through it now, not through a standalone LLM key.
  const projectPath = process.argv[2] || process.cwd();
  const provider = (process.argv[3] as Provider) || 'claude';

  const llm = new LLMOrchestrator();
  const env = new AgentEnvironment(projectPath, llm);

  console.log(`\n--- Task: routing a task for ${projectPath} (provider=${provider}) ---`);
  const result = await env.evaluateTask(
    "Fetch AORC precipitation data for the last available year",
    provider,
  );
  console.log("Result:", result);

  console.log("\n==========================================");
  console.log("Simulation Complete.");

  setTimeout(() => process.exit(0), 1000);
}

runSimulatedConversation();
