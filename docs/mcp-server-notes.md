# MCP server notes — BTC Vault Guardian (Workstream B)

Date: 2026-12-06. Author: Workstream B subagent. Status: **LIVE and verified**
at https://btc-vault-guardian-mcp.pages.dev/mcp (Cloudflare Pages).

## 1. What this is

A public, **read-only** MCP server (Streamable HTTP, stateless, JSON
responses) so other agents can discover what the BTC Vault Guardian agent
does and how to reach it — the ENS brief's "publish what an agent does and
how to reach it over MCP or A2A". There is deliberately no tool that can
move funds, sign, or write anything on-chain: no `execute`, no private key,
no API key anywhere in the code, config, or deployment. The server needs no
secret to run.

- Vault: GuardedVault `0x3e5683a272f482f17e2f28b9cb8963190924c488` on Tachi
  Signet (chain id `0x54434849`); TestUSD
  `0x7a35f5a2fec094ec866787577512451a0318c2ef` (18 decimals).
- Agent/strategy wallet: `0x707c46b9573b50bb6508af7abea4babf3d9c0af5`.
- ENS identity: `btcvaultguardian.eth` on Sepolia (chain id 11155111),
  resolver `0xCDe326fE64F0435D351e5B23E8e341Ed10601958`; subnames `agent.` and
  `strategy.` both resolve to the wallet above.

## 2. Architecture

```
mcp/
  src/constants.mjs         verified facts: addresses, demo txs, guardrails
  src/chain.mjs             plain-fetch chain reads (no ethers, works in Workers)
  src/tools.mjs             the 4 tools (shared by both servers)
  src/server.mjs            canonical server: official @modelcontextprotocol/sdk
  src/worker.mjs            Cloudflare Worker entry for the SDK build
  src/worker-standalone.mjs standalone Streamable HTTP handler (same tools)
  local-server.mjs          local Node server (verification only)
  verify-client.mjs         official SDK client verification script
  build.mjs / build-standalone.mjs   esbuild bundlers
  wrangler.toml             for a future wrangler deploy of the SDK build
```

Chain reads (all public, keyless):
- **Sepolia ENS** — `eth_call` to the Universal Resolver
  (`0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`) via public RPCs
  (`ethereum-sepolia-rpc.publicnode.com`, `rpc.sepolia.ethpandaops.io`).
  Namehash/dnsEncode/ABI encode-decode are hand-written on `js-sha3`
  (verified byte-identical to ethers' encoding and against the live
  resolver). Note: `rpc.sepolia.org` returns HTTP 404 (verified 2026-12-06)
  and is NOT in the fallback list.
- **Tachi Signet vault state** — `POST https://rpc-signet.tachibtc.com/tachi_evmCall`
  (the Tachi SDK's own read endpoint; raw `eth_call` is rejected by the
  public RPC without an API key). Reads `balanceOf(vault)`, `maxBps()`,
  `agent()` with 2 attempts. If the read fails, the tool returns the
  verified static facts with `live: null` and an error note — never an
  invented balance.

## 3. Tools (all read-only)

| Tool | Live? | Returns |
|---|---|---|
| `get_vault_status` | Yes — Tachi `evmCall` | Vault/token addresses, live TestUSD balance, live maxBps + agent, explorer links |
| `get_guardrails` | Static (contract rules) | maxBps 1000 = 10% single-move cap, whitelist-only, agent-only `execute()`, reason codes 1–4 (zero amount / not whitelisted / over cap / insufficient balance); violations emit `Rejected` and move no funds |
| `get_agent_identity` | Yes — Sepolia | `btcvaultguardian.eth` address + resolver + all 14 text records + `agent.`/`strategy.` subnames, resolved live. Unset records (`agent.registry`, `agent.lastDecision`) return `null`, never invented |
| `get_recent_decisions` | Recorded (Dec 5) | A-live EXECUTED 38,689 TestUSD (tx `02a34c07…860ec`); B-live REJECTED code 3 (tx `2a1e2e68…6b0e1`); B2-mock REJECTED code 2, 36,754.65 TestUSD to `0x…dEaD` (tx `8d9a65f5…79b18`); each with an explorer link |

## 4. Deployment status — LIVE

- **Public URL: https://btc-vault-guardian-mcp.pages.dev/mcp**
  (`GET /` returns an info JSON; `POST /mcp` is the MCP endpoint.)
- Cloudflare Pages project `btc-vault-guardian-mcp` (account
  `Ccestmignonne@gmail.com's Account`), Advanced Mode: `_worker.js` is the
  standalone build (`dist/worker-standalone.js`, 29,836 bytes).
- Deployment `17cafe08-46fa-4376-8eee-64f395d51199`, stage `deploy` =
  `success` 2026-12-06 05:56:04 UTC. Production URL
  https://btc-vault-guardian-mcp.pages.dev serves it (verified HTTP 200).

### Why Pages, not a Worker on workers.dev (read this before "fixing" it)

Two sandbox blockers, both verified, not assumed:
1. **API-created Workers do not route on workers.dev in this account.**
   The full SDK Worker (`btc-vault-guardian-mcp`, 423,447 bytes, gzip
   120,269) was uploaded via the Cloudflare API and deployed at 100%
   (deployment `90d5e6f6…`, automatic deployment confirmed), yet
   `https://btc-vault-guardian-mcp.next-ai-lab.workers.dev/` returned
   Error 1042 "No Workers script was found for this host" for 10+ minutes.
   A tiny probe Worker uploaded the same way 404'd identically, while the
   two wrangler-deployed siblings (`toeic-quiz` 200, `claire-toeic-quiz`
   308) resolve fine. There is no `workers_dev` toggle in the Cloudflare
   API spec, and the OAuth connector cannot create API tokens (403 on
   `/user/tokens/permission_groups`) or run `wrangler login`, so wrangler
   deploy was not possible from this sandbox. The dead Worker script has
   since been **deleted**; the probe Worker was deleted too; the KV staging
   namespace used for the upload was deleted too.
2. **The connector passes code through a single argv (128 KiB limit).**
   The SDK bundle (423 KiB) could not be inlined in one `execute` call
   ("Argument list too long"); it was staged via a temporary KV namespace
   in 5 chunks and assembled server-side (assembled length verified
   423,447 bytes) — that part worked; only the workers.dev routing failed.

The deployed build is therefore the **standalone** handler
(`src/worker-standalone.mjs`): same tools and data as the SDK build, only
the JSON-RPC/transport layer is hand-written (~30 KiB, so it deploys in
one connector call). It is verified with the **official SDK client**
(see §5) — if the official client accepts it, the endpoint genuinely
speaks MCP Streamable HTTP. The canonical SDK build remains in the repo
(`src/worker.mjs`, `wrangler.toml`); when wrangler access exists, deploy
it with `npx wrangler deploy` from `mcp/` and re-run §5 against the
workers.dev URL.

### Redeploy (standalone, via connector)

```bash
cd mcp
node build-standalone.mjs   # -> dist/worker-standalone.js
node deploy-pages2.mjs      # writes /tmp/cf-deploy-pages2.json (manifest {} + _worker.js)
/opt/hatch/bin/cloudflare execute --arguments-json "$(cat /tmp/cf-deploy-pages2.json)"
# then verify: npm run verify https://btc-vault-guardian-mcp.pages.dev/mcp
```

(Deploy scripts are kept in `mcp/` — `deploy-pages.mjs` is the superseded
first attempt that lacked the manifest; `deploy-pages2.mjs` is the working
one. `deploy-chunks.mjs` / `deploy-prepare.mjs` / `deploy-standalone.mjs`
document the Workers-API attempt; the KV namespace they used is deleted.)

## 5. Verification evidence

### Public endpoint — official SDK client (2026-12-06 ~06:00 UTC)

`node verify-client.mjs https://btc-vault-guardian-mcp.pages.dev/mcp`
→ **ALL MCP CALLS SUCCEEDED**. Full log:
`mcp/verification-log-public.json`. Summary:

- `initialize` → `protocolVersion: "2025-03-26"`,
  `serverInfo: { name: "btc-vault-guardian", version: "0.1.0" }`,
  `capabilities: { tools: {} }`
- `tools/list` → 4 tools:
  `get_vault_status, get_guardrails, get_agent_identity, get_recent_decisions`
- `tools/call get_vault_status` → live:
  `balanceTestUSD "735093"`, `balanceRaw "735093000000000000000000"`,
  `maxBps 1000`, `maxSingleMove "10% of vault balance"`,
  `agentOnChain 0x707c46b9573b50bb6508af7abea4babf3d9c0af5`,
  `agentMatchesKnownWallet true`, `maxBpsMatchesKnownRule true`
- `tools/call get_guardrails` → maxBps 1000, reason codes 1–4
- `tools/call get_agent_identity` → address
  `0x707c46b9573b50bb6508af7abea4babf3d9c0af5` (via
  `ethereum-sepolia-rpc.publicnode.com`), resolver matches known resolver,
  unset: `agent.registry, agent.lastDecision`; `agent.interface` still
  reads `"Node.js CLI (agent/agent.mjs); no public MCP/A2A endpoint yet"`
  (correct — the record update in §6 has not been done yet)
- `tools/call get_recent_decisions` → A-live EXECUTED, B-live REJECTED
  code 3, B2-mock REJECTED code 2

Same sequence was also run with raw `curl` (7 calls incl.
`notifications/initialized` → HTTP 202): `mcp/verification-log-public-curl.txt`.

### Local verification (same code, SDK build)

`npm run verify:local` against `local-server.mjs` → all calls succeeded
(log: `mcp/verification-log-local.json`); the standalone build was verified
the same way via a local shim (log:
`mcp/verification-log-standalone-local.json`). Both local logs are
gitignored; the public logs are committed as evidence.

### Caveats

- Live reads depend on public testnet RPCs: Sepolia publicnode/ethpandaops
  and Tachi `evmCall` (flaky at times — one Tachi call in testing took
  ~59 s; the tool retries and degrades honestly to `live: null`).
- Sandbox egress to Cloudflare hosts is flaky for `fetch`/undici POSTs
  (two public verifications failed transiently with `fetch failed` /
  60 s timeout, while `curl` POSTs to the same URL succeeded); the final
  SDK-client run succeeded on the first try. If a future check fails the
  same way, retry before concluding the endpoint is down — and check
  `GET https://btc-vault-guardian-mcp.pages.dev/` (should be HTTP 200
  info JSON) as a liveness probe.

## 6. ENS text-record update — owner step (do NOT do this from the sandbox)

Changing a text record needs the owner's wallet confirmation in her
browser. Nothing here changes any record.

**Exact new value for `agent.interface`:**

```
MCP server at https://btc-vault-guardian-mcp.pages.dev/mcp; Node.js CLI (agent/agent.mjs)
```

(Current value, verified live 2026-12-06:
`Node.js CLI (agent/agent.mjs); no public MCP/A2A endpoint yet` — this is
now out of date because the MCP server is live.)

**Steps for Claire (OKX Wallet, Sepolia):**

1. Open the ENS App for Sepolia: https://app.ens.dev/ — make sure the
   network is **Sepolia** and OKX Wallet is connected with the wallet that
   owns `btcvaultguardian.eth`.
2. Open `btcvaultguardian.eth` → **EDIT** (or Records → Edit records).
3. In **Text records**, find `agent.interface` and replace its value with
   the exact string above (copy-paste it; the URL must be exact).
4. Do not change any other record. (`agent.registry` and
   `agent.lastDecision` stay unset — Workstream A/C handle those.)
5. Click **PUBLISH** (or Save), then confirm the transaction in OKX Wallet
   (a small Sepolia ETH gas fee; no MockUSDC fee for record edits).
6. Verify: `get_agent_identity` on
   https://btc-vault-guardian-mcp.pages.dev/mcp should then show the new
   `agent.interface` value (or check the name in the ENS App / Sepolia
   explorer). If it still shows the old value, wait a minute and re-check
   — the MCP server reads the record live every call.

**For the ETHGlobal form:** the MCP endpoint to list is
`https://btc-vault-guardian-mcp.pages.dev/mcp`, and the live demo remains
https://btcvaultguardian.pages.dev.

## 7. What was NOT done / blockers

- The ENS `agent.interface` record was **not** changed (owner-only step, §6).
- No `workers.dev` URL exists for this server — API-created Workers don't
  route there in this account (§4). If a `*.workers.dev` URL is ever
  wanted, deploy via `wrangler login` + `npx wrangler deploy` (SDK build)
  and update §6's value to that URL instead.
- Nothing in the existing agent, dashboard, demo, README.md, or
  ENS-REGISTRATION.md was touched. No ETHGlobal form was touched.
- `.gitignore` gained `mcp/dist/` + the two local verification logs.
