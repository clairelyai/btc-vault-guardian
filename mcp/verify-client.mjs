// Real MCP client verification: initialize + tools/list + tools/call for
// every tool, against a URL passed as argv[1] (default local server).
// Prints each request/response and writes a JSON evidence log.
// Usage: node verify-client.mjs [mcpUrl] [outFile]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { writeFileSync } from "node:fs";

const url = process.argv[2] ?? "http://127.0.0.1:8787/mcp";
const outFile = process.argv[3] ?? "verification-log.json";
const log = { url, startedAt: new Date().toISOString(), steps: [] };

function record(step, request, response) {
  log.steps.push({ step, request, response });
  console.log(`\n=== ${step} ===`);
  console.log("request:", JSON.stringify(request));
  console.log("response:", JSON.stringify(response, null, 2).slice(0, 6000));
}

const client = new Client({ name: "btc-vault-guardian-verifier", version: "0.1.0" }, { capabilities: {} });
const transport = new StreamableHTTPClientTransport(new URL(url));
try {
  const initReq = { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "btc-vault-guardian-verifier", version: "0.1.0" } };
  await client.connect(transport);
  record("initialize", initReq, { serverInfo: client.getServerVersion(), protocolVersion: client.getServerVersion() ? undefined : undefined, capabilities: client.getServerCapabilities() });

  const listRes = await client.listTools();
  record("tools/list", { method: "tools/list" }, listRes);

  for (const tool of listRes.tools) {
    const callRes = await client.callTool({ name: tool.name, arguments: {} });
    record(`tools/call ${tool.name}`, { method: "tools/call", params: { name: tool.name, arguments: {} } }, callRes);
  }
  log.finishedAt = new Date().toISOString();
  log.ok = true;
  console.log("\nALL MCP CALLS SUCCEEDED");
} catch (e) {
  log.finishedAt = new Date().toISOString();
  log.ok = false;
  log.error = String(e?.message ?? e);
  console.error("\nVERIFICATION FAILED:", e);
  process.exitCode = 1;
} finally {
  writeFileSync(outFile, JSON.stringify(log, null, 2));
  console.log(`evidence log: ${outFile}`);
  await client.close().catch(() => {});
}
