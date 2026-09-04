import * as readline from 'readline';
import { AgentEnvironment } from './AgentEnvironment';
import { LLMOrchestrator } from './LLMOrchestrator';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log("==================================================");
console.log("HydroClaw Interactive CLI");
console.log("Enter a natural language task (e.g., 'Check the national water model forecast').");
console.log("Type 'exit' or 'quit' to close.");
console.log("==================================================");

// Initialize the LLM orchestrator
const llm = new LLMOrchestrator();
// Initialize the Agent Environment with the LLM
const env = new AgentEnvironment({ basin: 'Global', context: 'Interactive CLI' }, llm);

function promptUser() {
  rl.question('\nHydroClaw> ', async (input) => {
    const text = input.trim();
    if (text.toLowerCase() === 'exit' || text.toLowerCase() === 'quit') {
      console.log("Shutting down HydroClaw...");
      env.cleanup();
      rl.close();
      return;
    }

    if (text) {
      console.log(`\n[Agent] Analyzing request...`);
      try {
        const result = await env.evaluateTask(text);
        console.log(`\n[Agent] Task Completed:`);
        console.dir(result, { depth: null, colors: true });
      } catch (e) {
        console.error(`\n[Agent] Error processing task:`, e);
      }
    }
    
    promptUser();
  });
}

promptUser();
