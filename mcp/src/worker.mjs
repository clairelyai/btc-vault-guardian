// Cloudflare Worker entry — public MCP endpoint (stateless Streamable HTTP).
//   POST /mcp  -> MCP JSON-RPC (initialize, tools/list, tools/call, ping)
//   GET  /     -> human-readable info page (what this is, tools, no secrets)
//   GET  /mcp -> 405 with a hint (MCP uses POST; GET is for SSE streams,
//                 which stateless mode does not offer)
// A fresh server + transport is created per request (stateless mode:
// sessionIdGenerator undefined). No state, no secrets, no writes.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "./server.mjs";
import { TOOL_DEFS } from "./tools.mjs";

const INFO = {
  name: "btc-vault-guardian",
  description:
    "Public read-only MCP server for BTC Vault Guardian (ETHGlobal Agentic Markets). The AI agent proposes vault moves; the on-chain GuardedVault contract on Tachi Signet decides. Testnet only.",
  protocol: "MCP Streamable HTTP (stateless)",
  mcpEndpoint: "/mcp",
  methods: "POST /mcp with JSON-RPC (initialize, tools/list, tools/call)",
  tools: TOOL_DEFS.map((t) => ({ name: t.name, description: t.description })),
  readOnly: true,
  noExecutionNoSigning: "This server can never move funds or sign anything.",
  networks: ["Tachi Signet (vault)", "Sepolia (ENS identity)"],
  ensName: "btcvaultguardian.eth",
  repo: "https://github.com/clairelyai/btc-vault-guardian",
  liveDemo: "https://btcvaultguardian.pages.dev",
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "")) {
      return Response.json(INFO, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/mcp" || url.pathname === "/") {
      if (request.method === "GET" && url.pathname === "/mcp") {
        return Response.json(
          { error: "MCP Streamable HTTP uses POST here; GET is not a session stream in stateless mode.", use: "POST /mcp" },
          { status: 405, headers: { "cache-control": "no-store" } },
        );
      }
      const server = createMcpServer();
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      try {
        return await transport.handleRequest(request);
      } finally {
        await transport.close().catch(() => {});
        await server.close().catch(() => {});
      }
    }
    return Response.json({ error: "not found", use: "POST /mcp" }, { status: 404 });
  },
};
