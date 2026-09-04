import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AgentEnvironment } from './AgentEnvironment';
import { LLMOrchestrator } from './LLMOrchestrator';

// Initialize HydroClaw Core
const llm = new LLMOrchestrator();
const env = new AgentEnvironment({ basin: 'Global', context: 'MCP Server' }, llm);

// Initialize MCP Server
const server = new McpServer({
  name: "HydroClaw-MCP",
  version: "1.0.0"
});

// Register the primary HydroClaw execution tool
server.tool(
  "execute_hydro_task",
  "Execute a natural language task on the HydroClaw dual-runtime engine (JavaScript + Python).",
  {
    task_description: z.string().describe("The natural language description of the hydrological task to perform."),
  },
  async ({ task_description }) => {
    console.error(`[MCP] Received task: ${task_description}`);
    try {
      const result = await env.evaluateTask(task_description);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
      };
    } catch (e) {
      console.error(`[MCP] Error executing task:`, e);
      return {
        content: [{ type: "text", text: `Error: ${e.message}` }],
        isError: true
      };
    }
  }
);

// Start the server using stdio transport (Standard for Claude Desktop and Dr. Claw integrations)
async function run() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("HydroClaw MCP Server running on stdio");
}

run().catch((error) => {
  console.error("Fatal error running MCP server:", error);
  env.cleanup();
  process.exit(1);
});
