# BTC Vault Guardian — public MCP server

Read-only MCP server (Streamable HTTP) for the ETHGlobal Agentic Markets
project. Testnet only (Tachi Signet + Sepolia). No execution, no signing,
no secrets — the server cannot move funds.

**Live:** https://btc-vault-guardian-mcp.pages.dev/mcp
(`GET /` returns an info page; `POST /mcp` is the MCP endpoint.)

## Tools (all read-only)

| Tool | What it returns |
|---|---|
| `get_vault_status` | Vault/token addresses + **live** TestUSD balance, maxBps and agent address read from Tachi Signet, explorer links |
| `get_guardrails` | 10% single-move cap, whitelist-only, agent-only `execute()`, rejection reason codes 1–4 |
| `get_agent_identity` | `btcvaultguardian.eth` resolved **live** from Sepolia: address, resolver, all text records, `agent.`/`strategy.` subnames |
| `get_recent_decisions` | Dec 5 demo decisions (A EXECUTED, B REJECTED code 3, B2 REJECTED code 2) with explorer links |

## Files

- `src/constants.mjs` — verified addresses, tx hashes, guardrail rules
- `src/chain.mjs` — plain-fetch chain reads (Sepolia Universal Resolver via
  `eth_call`; Tachi Signet via `POST /tachi_evmCall`); no ethers, no secrets
- `src/tools.mjs` — the four tools (shared by both servers below)
- `src/server.mjs` — canonical server built on the official
  `@modelcontextprotocol/sdk` (`McpServer` + `WebStandardStreamableHTTPServerTransport`)
- `src/worker.mjs` — Cloudflare Worker entry for the SDK build
- `src/worker-standalone.mjs` — standalone Streamable HTTP handler with the
  **same tools** but no SDK dependency (29.8 KiB bundled). This is what is
  actually deployed live; see `docs/mcp-server-notes.md` for why.
- `local-server.mjs` — local Node server for verification (`npm start`)
- `verify-client.mjs` — official SDK client: initialize + tools/list +
  tools/call for every tool (`npm run verify <url>`)

## Run / verify

```bash
cd mcp
npm install
npm run build            # bundles the SDK worker -> dist/worker.js
node build-standalone.mjs # bundles the standalone worker -> dist/worker-standalone.js
npm start                # local server on http://127.0.0.1:8787/mcp
npm run verify:local     # SDK client against localhost
npm run verify https://btc-vault-guardian-mcp.pages.dev/mcp   # against live
```

## Deploy

Live deployment is a Cloudflare Pages project (`btc-vault-guardian-mcp`,
Advanced Mode `_worker.js` = standalone build) — see
`docs/mcp-server-notes.md` for the exact redeploy steps and for the
workers.dev problem that forced this route. When wrangler access exists,
`npx wrangler deploy` (see `wrangler.toml`) deploys the SDK build instead.
