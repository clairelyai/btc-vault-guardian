// Shared MCP server factory: same tools for the local Node server and the
// Cloudflare Worker. Read-only by construction (see src/tools.mjs).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TOOL_DEFS, callTool } from "./tools.mjs";

export function createMcpServer() {
  const server = new McpServer(
    { name: "btc-vault-guardian", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  for (const def of TOOL_DEFS) {
    server.registerTool(def.name, { description: def.description, inputSchema: {} }, async () => {
      const result = await callTool(def.name);
      return { content: result.content, structuredContent: result.structuredContent };
    });
  }
  return server;
}
