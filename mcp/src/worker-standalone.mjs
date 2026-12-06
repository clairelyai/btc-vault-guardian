// Standalone (no-SDK) Cloudflare Worker entry — SAME tools, SAME data as
// the SDK server (src/tools.mjs), only the JSON-RPC / Streamable HTTP layer
// is implemented by hand.
//
// WHY this file exists (2026-12-06): the canonical server IS the official
// @modelcontextprotocol/sdk (src/server.mjs + src/worker.mjs) and is verified
// locally. But two sandbox limits block deploying that bundle:
//   1. The Cloudflare connector's `execute` passes code through a single
//      argv (128 KiB limit); the SDK bundle is 423 KiB, so it cannot be
//      inlined in one call.
//   2. Workers created through the Cloudflare API in this account do NOT
//      get workers.dev routing (Error 1042, verified with a tiny probe
//      worker AND the full SDK upload — both deployed at 100% yet both
//      404 on workers.dev, while wrangler-deployed siblings resolve).
//      There is no workers.dev toggle in the API spec, and the OAuth
//      connector cannot create API tokens (403) or run `wrangler login`.
// This standalone entry is ~45 KiB bundled, so it deploys in ONE connector
// call, and it is verified with the OFFICIAL SDK client (verify-client.mjs)
// exactly like the SDK server — if the official client accepts it, the
// endpoint genuinely speaks MCP Streamable HTTP (stateless, JSON responses).
// When wrangler access is available, prefer deploying src/worker.mjs (the
// SDK build) over this file; the tools and data are shared, so behaviour
// is identical.
import { TOOL_DEFS, callTool } from "./tools.mjs";

const SERVER_INFO = { name: "btc-vault-guardian", version: "0.1.0" };
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2025-06-18", "2024-11-05"];

const INFO = {
  name: "btc-vault-guardian",
  description:
    "Public read-only MCP server for BTC Vault Guardian (ETHGlobal Agentic Markets). The AI agent proposes vault moves; the on-chain GuardedVault contract on Tachi Signet decides. Testnet only.",
  protocol: "MCP Streamable HTTP (stateless)",
  mcpEndpoint: "/mcp",
  methods: "POST /mcp with JSON-RPC (initialize, tools/list, tools/call)",
  implementation: "standalone Streamable HTTP handler (same tools as the @modelcontextprotocol/sdk build; see mcp-server-notes.md)",
  tools: TOOL_DEFS.map((t) => ({ name: t.name, description: t.description })),
  readOnly: true,
  noExecutionNoSigning: "This server can never move funds or sign anything.",
  networks: ["Tachi Signet (vault)", "Sepolia (ENS identity)"],
  ensName: "btcvaultguardian.eth",
  repo: "https://github.com/clairelyai/btc-vault-guardian",
  liveDemo: "https://btcvaultguardian.pages.dev",
};

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}
function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

// One JSON-RPC message. Returns a response object, or null for
// notifications (no `id`) which get no response.
async function handleMessage(msg) {
  const isNotification = msg.id === undefined || msg.id === null;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNotification ? null : rpcError(msg.id ?? null, -32600, "Invalid Request");
  }
  try {
    switch (msg.method) {
      case "initialize": {
        const requested = msg.params?.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : SUPPORTED_PROTOCOL_VERSIONS[0];
        return rpcResult(msg.id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        });
      }
      case "notifications/initialized":
      case "notifications/cancelled":
      case "notifications/progress":
        return null; // notification: no response
      case "ping":
        return rpcResult(msg.id, {});
      case "tools/list":
        return rpcResult(msg.id, { tools: TOOL_DEFS });
      case "tools/call": {
        const name = msg.params?.name;
        const def = TOOL_DEFS.find((t) => t.name === name);
        if (!def) return rpcError(msg.id, -32602, `unknown tool: ${String(name)}`);
        const result = await callTool(name);
        return rpcResult(msg.id, {
          content: result.content,
          structuredContent: result.structuredContent,
          isError: false,
        });
      }
      default:
        return isNotification ? null : rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    return isNotification ? null : rpcError(msg.id, -32603, String(e?.message ?? e).slice(0, 300));
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "")) {
      return Response.json(INFO, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname !== "/mcp" && url.pathname !== "/") {
      return Response.json({ error: "not found", use: "POST /mcp" }, { status: 404 });
    }
    if (request.method === "GET") {
      return Response.json(
        { error: "MCP Streamable HTTP uses POST here; GET is not a session stream in stateless mode.", use: "POST /mcp" },
        { status: 405, headers: { "cache-control": "no-store" } },
      );
    }
    if (request.method !== "POST") {
      return Response.json({ error: "method not allowed", use: "POST /mcp" }, { status: 405 });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
    }
    const messages = Array.isArray(body) ? body : [body];
    const responses = [];
    for (const m of messages) {
      const r = await handleMessage(m);
      if (r !== null) responses.push(r);
    }
    if (responses.length === 0) return new Response(null, { status: 202 });
    // Single JSON-RPC response (the spec allows plain JSON instead of SSE).
    const payload = Array.isArray(body) ? responses : responses[0];
    return Response.json(payload, { headers: { "cache-control": "no-store" } });
  },
};
