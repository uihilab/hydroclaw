import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AgentEnvironment } from './AgentEnvironment.js';
import { LLMOrchestrator } from './LLMOrchestrator.js';

const llm = new LLMOrchestrator();

// Initialize MCP Server
const server = new McpServer({
  name: "HydroClaw-MCP",
  version: "1.0.0"
});

// Register the primary HydroClaw execution tool
server.tool(
  "execute_hydro_task",
  "Execute a natural language hydrology task (data fetch, statistical analysis, etc.) against HydroClaw's registered compute skills for the current project. Always pass your own current working directory as project_path and your own identity as provider so the task runs with the right project context.",
  {
    task_description: z.string().describe("The natural language description of the hydrological task to perform."),
    project_path: z.string().describe("Absolute path of the current project/workspace directory (your cwd)."),
    provider: z.enum(["claude", "codex", "gemini"]).describe("Your own identity — which agent is calling this tool."),
  },
  async ({ task_description, project_path, provider }) => {
    console.error(`[MCP] Received task: ${task_description} (project=${project_path}, provider=${provider})`);
    const env = new AgentEnvironment(project_path, llm);
    try {
      const result = await env.evaluateTask(task_description, provider);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
      };
    } catch (e: any) {
      console.error(`[MCP] Error executing task:`, e);
      return {
        content: [{ type: "text", text: `Error: ${e.message}` }],
        isError: true
      };
    } finally {
      env.cleanup();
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
  process.exit(1);
});
