import * as readline from 'readline';
import { AgentEnvironment } from './AgentEnvironment.js';
import { LLMOrchestrator } from './LLMOrchestrator.js';
import type { Provider } from './LLMOrchestrator.js';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log("==================================================");
console.log("HydroClaw Interactive CLI");
console.log("Enter a natural language task (e.g., 'Check the national water model forecast').");
console.log("Usage: tsx cli.ts [projectPath] [claude|codex|gemini]");
console.log("Type 'exit' or 'quit' to close.");
console.log("==================================================");

const projectPath = process.argv[2] || process.cwd();
const provider = (process.argv[3] as Provider) || 'claude';

const llm = new LLMOrchestrator();
const env = new AgentEnvironment(projectPath, llm);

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
        const result = await env.evaluateTask(text, provider);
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
