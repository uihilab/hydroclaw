import { AgentEnvironment } from './AgentEnvironment';
import { LLMOrchestrator } from './LLMOrchestrator';

async function runSimulatedConversation() {
  console.log("==========================================");
  console.log("HydroClaw Dynamic Generalization Test");
  console.log("==========================================");

  // You must set GEMINI_API_KEY in a .env file or environment variable for this to work
  const llm = new LLMOrchestrator();
  const env = new AgentEnvironment({ basin: 'Amite' }, llm);

  console.log("\n--- Task 1: Testing Dynamic JS Module ---");
  const task1Result = await env.evaluateTask("Retrieve data using the example js retrieval skill for the Amite basin");
  console.log("Result:", task1Result);

  console.log("\n--- Task 2: Testing Dynamic Python Module ---");
  const task2Result = await env.evaluateTask("Run the example python modeling compute for a random forest model type");
  console.log("Result:", task2Result);

  console.log("\n==========================================");
  console.log("Simulation Complete.");
  
  setTimeout(() => process.exit(0), 1000);
}

runSimulatedConversation();
