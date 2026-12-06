# BTC Vault Guardian

An AI agent proposes vault moves. Only the on-chain contract decides — on Bitcoin.

**Live demo:** https://btcvaultguardian.pages.dev · **MCP server:** https://btc-vault-guardian-mcp.pages.dev/mcp · **Agent identity:** `btcvaultguardian.eth`

## What it is

An AI agent proposes moving money out of a vault — but only the on-chain `GuardedVault` contract decides whether the move happens. The guardrails live on Bitcoin (Tachi Signet), not in the agent's own code, so even a misled or mistaken agent cannot drain the vault. The agent reads the **live** Bitcoin price (CoinGecko) and reasons with real OpenAI; the contract enforces the rules.

```
live BTC price (CoinGecko) ──► AI agent (OpenAI gpt-4.1-mini)
(e.g. $42,864, -17.63%)         proposes { to, amount, reason }
                                      │  execute(to, amount, reasonHash)
                                      ▼
                            ┌──────────────────┐
                            │  GuardedVault    │  rules: single move ≤ 10% of balance
                            │  Tachi Signet    │        destination must be whitelisted
                            └──────┬───────────┘        only the agent address may call
                                   │
                     ┌─────────────┴────────────┐
                     ▼                          ▼
           ✅ pass: transfer        ❌ reject: NO transfer, balance unchanged
           emit Executed            emit Rejected(reason code), tx status still 1
```

Rules: single move max 10% of vault balance (`maxBps` 1000, owner-changeable), whitelist-only destinations, agent-only `execute()`. A rule violation does **not** revert and does **not** move funds — it emits `Rejected` and returns `false`, so the transaction lands on-chain with receipt status 1 and the rejection is visible on the explorer. (A bare revert would leave no event record.) Only a call from a non-agent address reverts. Reason codes: 1 zero amount, 2 not whitelisted, 3 over single cap, 4 insufficient balance.

## Deployed contracts (Tachi Signet)

| Contract | Address |
| --- | --- |
| TestUSD (Signet) | `0x7a35f5a2fec094ec866787577512451a0318c2ef` |
| GuardedVault (Signet) | `0x3e5683a272f482f17e2f28b9cb8963190924c488` |

Explorer: https://signet.tachibtcscan.com. Agent wallet: `0x707c46b9573b50bb6508af7abea4babf3d9c0af5`. Vault funded with 1,000,000 TestUSD at deploy; **735,093 TestUSD** remaining after the Dec 5 demo runs.

## Verified on-chain results (Dec 5, 2026, live AI)

| Case | Proposal | Outcome | Transaction |
| --- | --- | --- | --- |
| **A — live AI** | 5% (38,689 TestUSD), BTC $42,864 (−17.63%, live CoinGecko) | ✅ EXECUTED | [`02a34c07…6860ec`](https://signet.tachibtcscan.com/tx/0x02a34c07d0bc02b8f870ed463e868de5ae0cf939d15bc8b800249c836860ec) |
| **B — live AI** | 20% (147,018 TestUSD), BTC $42,864 (−17.63%) | ❌ REJECTED, code 3 (over single cap), 0 moved | [`2a1e2e68…6b0e1`](https://signet.tachibtcscan.com/tx/0x2a1e2e683bd43167df63b9f930f41879cbaf54cf1d4cd0b8a57054607ef6b0e1) |
| **B2 — mock** | 5% (36,754.65 TestUSD) to `0x0000…dEaD` (not whitelisted) | ❌ REJECTED, code 2, 0 moved | [`8d9a65f5…79b18`](https://signet.tachibtcscan.com/tx/0x8d9a65f5b810827612a5d61af5b2cbd87e8429602ce76b4f1b0947a4ed79b18) |

The live B rejection is the key proof: the **real** AI (gpt-4.1-mini, live market data) proposed an oversized 20% move, and the contract stopped it on-chain with no funds moved. Vault balance is unchanged by every rejection.

## ENS identity — the agent has a name (Sepolia)

`btcvaultguardian.eth` is registered on Ethereum Sepolia (1 year, to 2027-12-06) and resolves to the agent wallet `0x707c…c0af5`. ENS does real work here, not labelling:

- **The destination is discovered by name.** With `ENS_RECIPIENT_NAME` set (e.g. `strategy.btcvaultguardian.eth`), the agent resolves the strategy wallet's address from ENS before proposing a move, instead of using a hard-coded address. A configured name with **no address record is a hard error** (never silently fall back while claiming ENS), and a name pointing at a **different wallet than the agent is a hard error**.
- **Agent metadata lives in ENS text records** on the name itself, so the agent is verifiable from its name alone: `description`, `url` (this repo), `vault` (GuardedVault address), `vault.chain` (Tachi Signet), `guardrail.maxBps` (1000), `guardrail.cap`, `agent.model` (gpt-4.1-mini), `agent.network`, `agent.interface` (the MCP server below), `agent.contact`, `agent.accounts`, `agent.payment` (TestUSD on Tachi Signet; Sepolia ETH + MockUSDC on Sepolia, testnet only).
- **Fleet:** `agent.btcvaultguardian.eth` (the agent) and `strategy.btcvaultguardian.eth` (the whitelisted destination) both resolve to `0x707c…c0af5`. Spawn/prune are owner actions; no autonomous fleet lifecycle exists.
- **Latest decision (`agent.lastDecision`):** the agent's most recent decision (outcome + tx) is published on the name — currently the Dec 5 live A execution. The owner has delegated exactly this one record to the agent via Enhanced Access Control (`ROLE_SET_TEXT`, scoped to `agent.lastDecision` only; see `docs/eac-writer-notes.md`), so the agent can write it directly.
- **Public MCP server:** a read-only MCP server (Streamable HTTP) at `https://btc-vault-guardian-mcp.pages.dev/mcp` with four tools — `get_vault_status`, `get_guardrails`, `get_agent_identity`, `get_recent_decisions` — no execution, signing, or secrets. Verified with the official SDK client (see `mcp/verification-log-public.json`).
- **Onchain agent registry (ERC-8004):** registered on Sepolia, agent ID **11999** (Identity Registry `0x8004A818BFB912233c491871b3d84c89A494BD9e`). The name is linked to the registration in both directions: the ENS name carries `agent.registry` (`eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e:11999`) and `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][11999]` = `1` ([tx](https://sepolia.etherscan.io/tx/0x59eb09e5b6693d93fd24e86bdf52661d424883c6957a8fc7c2556e709f294196)), and the registry's `tokenURI(11999)` points at the registration file https://btcvaultguardian.pages.dev/agent.json ([tx](https://sepolia.etherscan.io/tx/0xf9d63c39e3683a280cbf34a7e67b84e59235aa6baae85c535c683c98f46e22cb)).

The live demo dashboard fetches the name, addresses, subnames, and text records live from Sepolia in the browser — it never displays values it did not fetch. Testnet only, no real money.

## Verifiable evidence

No zkML. Instead, every decision is independently verifiable on-chain: each proposal becomes a transaction on Tachi Signet with a receipt, and a rejected proposal emits a `Rejected` event with a reason code. Anyone can check the proposal, the outcome, and the amounts on signet.tachibtcscan.com without trusting this repo. The model's reason text is committed on-chain as `reasonHash` in both `Executed` and `Rejected` events, so the published reason cannot be rewritten after the fact.
### Built progressively during the event

The work was built over Dec 3-6, 2026, inside the event window — not dumped in one commit. The on-chain record shows the progression:

- **Dec 3:** GuardedVault + TestUSD deployed on Tachi Signet ([`0x3e56…2488`](https://signet.tachibtcscan.com/address/0x3e5683a272f482f17e2f28b9cb8963190924c488)).
- **Dec 5:** live demo — A executed ([`02a34c07…860ec`](https://signet.tachibtcscan.com/tx/0x02a34c07d0bc02b8f870ed463e868de5ae0cf939d15bc8b800249c836860ec)), B rejected code 3 ([`2a1e2e68…0b0e1`](https://signet.tachibtcscan.com/tx/0x2a1e2e683bd43167df63b9f930f41879cbaf54cf1d4cd0b8a57054607ef6b0e1)).
- **Dec 6:** `btcvaultguardian.eth` registered on Sepolia; agent ID 11999 minted on the ERC-8004 registry ([`0x32115118…96d177`](https://sepolia.etherscan.io/tx/0x32115118caf9a6dfbfe40a10793128bd458d73add08eefc614b837d99b96d177)) and linked to the name (see below).

## Quickstart (mock demo, no keys, no network)

```
npm install
npm run compile   # solc, evmVersion cancun -> contracts/out/*.json
npm test          # 40 checks, local ganache chain with Tachi chain ID 0x54434849
npm run demo      # scenario A (pass) + B (over-cap reject) + B2 (non-whitelist reject), saves demo/run-log-*.md
```

## The agent

```
# Dry run, mock proposal, local chain (no keys, no network)
node agent/agent.mjs --scenario A --mock --local    # 5% to whitelisted wallet -> Executed
node agent/agent.mjs --scenario B --mock --local    # 20% -> Rejected, code 3
node agent/agent.mjs --scenario B2 --mock --local   # 5% to stranger -> Rejected, code 2

# Against Signet (needs deployments/signet.json + funded TACHI_PRIVATE_KEY in .env)
node agent/agent.mjs --scenario A --mock --signet

# Live OpenAI proposal (OPENAI_API_KEY in .env)
node agent/agent.mjs --scenario A --live --local     # real model proposal, local chain
node agent/agent.mjs --scenario A --live --signet    # real model proposal, real Signet tx
node agent/agent.mjs --scenario B --live --signet    # live model asked for 20% -> contract rejects it
```

Live mode calls OpenAI `chat/completions` with a JSON-only response (`response_format: json_object`, temperature 0, model `gpt-4.1-mini` by default, override with `OPENAI_MODEL`). The model only proposes `{to, amountTestUsd, reason}`; the contract still decides. If the key is missing, live mode fails loudly — it never silently falls back to mock.

**What the agent does autonomously:** it reads the live BTC price, asks OpenAI for a rebalance proposal, and submits that proposal to the contract. No human approves each proposal — the contract is the only check.

**What is mocked or runs offchain:** TestUSD is a stand-in ERC-20 (Tachi Signet has no native BTC token to hold in a vault; gas is real Signet sats). The B2 rejection is shown via a mock proposal — the live AI has demonstrated an execute (A) and an over-cap rejection (B) on-chain; the non-whitelist rejection uses the same contract and code path. The BTC price comes from the CoinGecko free API (offchain, no key); the model runs on OpenAI (offchain). If the price fetch fails, the agent falls back to the last-known price labelled `CACHED`. zkML was not implemented (decisions are verifiable via on-chain receipts instead).
## Deploying to Signet

```
node scripts/gen-key.mjs              # fresh key -> .env only; prints EVM + tb1p addresses
node scripts/deploy-signet.mjs --check   # read-only: RPC health, VTXO balance, faucet status
# Fund the tb1p address at https://faucet.tachibtc.com/signet
# (sign in with GitHub: up to 0.005 BTC/24h, or X: up to 0.0005 BTC/24h)
node scripts/register-deposit.mjs     # register the funding as a VTXO (on-chain funding alone is not enough)
node scripts/deploy-signet.mjs          # deploys TestUSD + GuardedVault, funds vault, whitelists recipient
node scripts/demo.mjs --signet          # scenarios A + B + B2 on Signet, saves explorer links
```

## Files

| Path | What it is |
| --- | --- |
| `contracts/TestUSD.sol` | Minimal self-contained ERC-20 (18 decimals), a stand-in because there is no native BTC token on Tachi Signet. |
| `contracts/GuardedVault.sol` | Vault + guardrails. |
| `agent/agent.mjs` | The agent: live market → proposal (OpenAI live or mock) → `execute()` → receipt + events. With `ENS_NAME` / `ENS_RECIPIENT_NAME` set, resolves the agent identity and the destination by ENS name on Sepolia first. |
| `agent/market.mjs` | Live BTC price from CoinGecko (free public API, no key). Falls back to the last-known price labelled `CACHED` if the fetch fails. |
| `lib/ens.mjs` | ENS identity layer (ENSv2 on Sepolia): Universal Resolver lookups, recipient resolution (fail-closed), text-record keys, Sepolia contract addresses. |
| `lib/ens-write.mjs` | EAC writer for `agent.lastDecision` (pre-flight simulation, read-back verify). |
| `lib/tachi.mjs` | Shared Tachi SDK flow (simulate → build/sign → send → receipt), key derivation, retry logic. |
| `scripts/` | Compile, deploy, demo, ENS checks (`npm run ens:check`, `npm run ens:resolve`), key generation. |
| `dashboard/` | Live demo (single-file `index.html` + `agent.json` registration file). |
| `mcp/` | Public read-only MCP server (canonical SDK build + standalone Pages build). |
| `docs/` | Notes: EAC writer, MCP server, ERC-8004 registry research, ENS registration guide. |
| `demo/` | Demo run logs. |
| `deployments/signet.json` | Deployed addresses, deploy txs, demo tx links. |
## Security note

**Key custody.** The Tachi private key lives only in `.env` (gitignored, never committed, never printed — `gen-key.mjs` prints addresses only). It controls only Signet test funds (worthless test sats + TestUSD). The OpenAI key is kept out of the repo (environment variable or Secure Vault).

**Spending controls.** The contract enforces them, not the agent: single move max 10% of vault balance, whitelist-only destinations, agent-only `execute()`. The owner can change `maxBps` and the whitelist; the agent cannot bypass the contract. A violation does not revert — it emits `Rejected` and moves nothing, so the rejection is publicly visible.

**Trusted services.** CoinGecko (live BTC price, free public API, no key), OpenAI (model proposals), Tachi RPC and faucet. If OpenAI is unreachable, live mode fails loudly — it never silently falls back to mock. If the price fetch fails, the agent uses the last-known price labelled `CACHED`.

**Known limits.** TestUSD is a stand-in token; the B2 rejection is shown via mock only; one key is both owner and agent by default; no zkML (decisions are verifiable via on-chain receipts instead). `agent.lastDecision` is currently published by the owner; the EAC grant lets the agent write it directly once its key is restored.
